//! A thin, optional client for Finnhub's `/quote` endpoint — the second
//! live-price provider alongside Alpha Vantage (`live_prices.rs`); only
//! one is ever active at a time (see `live_price_provider.rs`). Mirrors
//! `live_prices.rs`'s shape exactly: a pure, network-free parser fully
//! unit tested against Finnhub's exact response shapes, plus a thin
//! untested `fetch_quote` HTTP wrapper — same accepted gap that module's
//! own doc comment explains.
use rust_decimal::Decimal;
use serde_json::Value;
use std::str::FromStr;

const BASE_URL: &str = "https://finnhub.io/api/v1/quote";

/// Fetches the current price for `symbol` using `api_key`. `Ok(None)`
/// means Finnhub recognized the request but has no data for that symbol
/// (every price field comes back zeroed out) — not an error, same
/// "nothing to update" contract as `live_prices::fetch_quote`.
pub async fn fetch_quote(client: &reqwest::Client, api_key: &str, symbol: &str) -> Result<Option<Decimal>, String> {
    fetch_quote_from(client, api_key, symbol, BASE_URL).await
}

// Private transport seam: production always uses BASE_URL; tests use a loopback fixture.
async fn fetch_quote_from(client: &reqwest::Client, api_key: &str, symbol: &str, base_url: &str) -> Result<Option<Decimal>, String> {
    let response = client
        .get(base_url)
        .query(&[("symbol", symbol), ("token", api_key)])
        .send()
        .await
        .map_err(|_| super::message::unreachable("Finnhub"))?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(|_| super::message::unusable("Finnhub"))?;
    parse_quote_response(status, &body)
}

/// Parses a `/quote` response body given its HTTP status. Pure and
/// network-free on purpose, same reasoning as
/// `live_prices::parse_global_quote_response`.
///
/// **The quirk this exists to handle**: unlike Alpha Vantage, Finnhub
/// signals an invalid key (401), a plan/entitlement restriction (403), and
/// a rate limit (429) as real HTTP status codes rather than
/// HTTP-200-with-a-JSON-key, so `status` is checked before the body is
/// treated as a quote at all. A recognized success response with every
/// price field zeroed out (`c: 0`, etc.) is Finnhub's "no data for this
/// symbol" shape — mapped to `Ok(None)`, the same as Alpha Vantage's empty
/// `Global Quote` object. Some unsupported symbols instead return HTTP 200
/// with an `{"error": "..."}` body — surfaced as a real error, the same as
/// Alpha Vantage's `"Error Message"`.
///
/// 403 specifically (distinct from 401's "your key itself is bad") means
/// the key is valid but Finnhub's free tier doesn't include this
/// particular symbol (observed in practice for some indices/mutual funds)
/// — a real report showed this landing in the generic `status != 200`
/// branch below and dumping Finnhub's raw `{"error":"You don't have
/// access to this resource."}` body straight into the UI. That's every bit
/// as recognized and expected as a 401/429, so it gets the same
/// plain-English treatment instead of a raw JSON echo.
pub fn parse_quote_response(status: u16, body: &str) -> Result<Option<Decimal>, String> {
    if status == 401 {
        return Err(super::message::key_rejected("Finnhub"));
    }
    if status == 403 {
        return Err("Finnhub's plan doesn't include this symbol".to_string());
    }
    if status == 429 {
        return Err(super::message::rate_limited("Finnhub"));
    }
    if status != 200 {
        return Err(super::message::unusable("Finnhub"));
    }

    let value: Value = serde_json::from_str(body).map_err(|_| super::message::unusable("Finnhub"))?;

    if let Some(err) = value.get("error").and_then(Value::as_str) {
        eprintln!("Finnhub reported an error: {err}");
        return Err(super::message::unusable("Finnhub"));
    }

    let price_value = value.get("c").ok_or_else(|| "Finnhub's response was missing a price field".to_string())?;
    let price_f64 = price_value
        .as_f64()
        .ok_or_else(|| "Finnhub's response had a non-numeric price field".to_string())?;
    if price_f64 == 0.0 {
        return Ok(None); // recognized shape, but no data — unknown/unsupported symbol
    }
    Decimal::from_str(&price_value.to_string())
        .map(Some)
        .map_err(|_| super::message::unusable("Finnhub"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn native_quote_http_body_errors_never_expose_api_key() {
        let server = crate::live_prices::quote_http_fixture::QuoteServer::truncated(200, "truncated");
        let error = fetch_quote_from(
            &crate::live_prices::quote_http_fixture::client(),
            "QA_SECRET_KEY_DO_NOT_SHOW",
            "MSFT",
            &server.url,
        )
        .await
        .unwrap_err();
        assert!(error.contains("didn't send a usable price"));
        assert!(!error.contains("QA_SECRET_KEY_DO_NOT_SHOW"));
        server.finish(&[("symbol", "MSFT"), ("token", "QA_SECRET_KEY_DO_NOT_SHOW")]);
    }

    #[tokio::test]
    async fn native_quote_http_connection_errors_never_expose_api_key() {
        let client = crate::live_prices::quote_http_fixture::client();
        let error = fetch_quote_from(&client, "QA_SECRET_KEY_DO_NOT_SHOW", "MSFT", "http://127.0.0.1:0/quote")
            .await
            .unwrap_err();
        assert!(error.contains("Couldn't reach"));
        assert!(
            !error.contains("QA_SECRET_KEY_DO_NOT_SHOW"),
            "request credentials must not reach the user-visible error"
        );
        assert!(!error.contains("apikey=") && !error.contains("token="));
    }

    #[tokio::test]
    async fn native_quote_http_finnhub_errors_and_success_preserve_request() {
        let client = crate::live_prices::quote_http_fixture::client();
        for (status, body, expected_error) in [
            (401, "fixture rejected key", Some("didn't accept your API key")),
            (403, r#"{"error":"private provider wording"}"#, Some("plan doesn't include this symbol")),
            (429, "fixture rate limit", Some("limit on price requests was reached")),
            (500, "fixture unavailable", Some("didn't send a usable price")),
            (200, "not json", Some("didn't send a usable price")),
            (200, r#"{"error":"fixture error"}"#, Some("didn't send a usable price")),
            (200, r#"{"c":123.45}"#, None),
        ] {
            let server = crate::live_prices::quote_http_fixture::QuoteServer::new(status, body);
            let result = fetch_quote_from(&client, "qa key&?", "MS FT&?", &server.url).await;
            if let Some(message) = expected_error {
                assert!(result.unwrap_err().contains(message));
            } else {
                assert_eq!(result.unwrap(), Some(Decimal::from_str("123.45").unwrap()));
            }
            server.finish(&[("symbol", "MS FT&?"), ("token", "qa key&?")]);
        }
    }

    #[test]
    fn parse_quote_response_returns_price_from_a_successful_response() {
        let body = r#"{"c": 261.74, "d": 3.75, "dp": 1.45, "h": 264.89, "l": 260.36, "o": 261.07, "pc": 257.99, "t": 1582641000}"#;

        let price = parse_quote_response(200, body).unwrap();

        assert_eq!(price, Some("261.74".parse().unwrap()));
    }

    #[test]
    fn parse_quote_response_returns_none_for_an_all_zero_quote() {
        let body = r#"{"c": 0, "d": 0, "dp": 0, "h": 0, "l": 0, "o": 0, "pc": 0, "t": 0}"#;

        let price = parse_quote_response(200, body).unwrap();

        assert_eq!(price, None);
    }

    #[test]
    fn parse_quote_response_returns_an_error_for_an_error_body() {
        let body = r#"{"error": "Symbol not supported."}"#;

        let result = parse_quote_response(200, body);

        let message = result.unwrap_err();
        assert!(message.contains("didn't send a usable price"));
        assert!(
            !message.contains("Symbol not supported") && !message.contains('{'),
            "provider text leaked: {message}"
        );
    }

    #[test]
    fn parse_quote_response_error_matrix() {
        struct Case {
            label: &'static str,
            status: u16,
            body: &'static str,
            expected_substring: Option<&'static str>,
        }
        let cases = [
            Case {
                label: "invalid api key status",
                status: 401,
                body: r#"{"error":"API key not valid"}"#,
                expected_substring: Some("API key"),
            },
            Case {
                label: "plan-restricted symbol status",
                status: 403,
                body: r#"{"error":"You don't have access to this resource."}"#,
                expected_substring: Some("plan"),
            },
            Case {
                label: "rate limit status",
                status: 429,
                body: "",
                expected_substring: Some("limit on price requests"),
            },
            Case {
                label: "malformed json",
                status: 200,
                body: "not json at all",
                expected_substring: None,
            },
            Case {
                label: "unexpected status",
                status: 500,
                body: "internal server error",
                expected_substring: None,
            },
        ];

        for case in cases {
            let result = parse_quote_response(case.status, case.body);
            assert!(result.is_err(), "case: {}", case.label);
            if let Some(substring) = case.expected_substring {
                assert!(result.unwrap_err().contains(substring), "case: {}", case.label);
            }
        }
    }

    /// Regression test for a real report: a 403 for a plan-restricted
    /// symbol used to fall into the generic "unexpected response" branch
    /// and echo Finnhub's raw JSON error body straight into the app's UI
    /// (`Live prices: ... — PLIDX: unexpected response from Finnhub (HTTP
    /// 403): {"error":"You don't have access to this resource."}`). The
    /// message must be plain English with no leaked JSON or HTTP jargon.
    #[test]
    fn parse_quote_response_403_never_leaks_the_raw_json_body() {
        let result = parse_quote_response(403, r#"{"error":"You don't have access to this resource."}"#);

        let message = result.unwrap_err();
        assert!(!message.contains('{'), "expected no raw JSON in the message, got: {message}");
        assert!(!message.contains("403"), "expected no raw HTTP status in the message, got: {message}");
    }
}
