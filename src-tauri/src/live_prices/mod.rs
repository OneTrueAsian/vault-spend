//! A thin, optional client for Alpha Vantage's `GLOBAL_QUOTE` endpoint —
//! this app's only network dependency, used solely to look up a stock's
//! current price when the user has opted in (see `get_live_price_settings`
//! in commands.rs). Kept separate from `core/` since this is an external-
//! integration concern, not budgeting domain logic — the same reasoning
//! that keeps `backups.rs`/`config.rs`/`profiles.rs` out of `core/` too.
pub(crate) mod finnhub;
pub(crate) mod provider;
#[cfg(test)]
pub(crate) mod quote_http_fixture;
pub(crate) mod stockdata;
pub(crate) mod twelve_data;

/// Plain wording for a quote that failed (VS-51). Never includes the provider's reply, an HTTP status or network-library text:
/// those mean nothing to the person reading the Investments status line, and a reply can echo request details.
pub(crate) mod message {
    pub fn key_rejected(provider: &str) -> String {
        format!("{provider} didn't accept your API key. Check it in Settings → Live stock prices.")
    }
    pub fn rate_limited(provider: &str) -> String {
        format!("{provider}'s limit on price requests was reached. Try again later.")
    }
    pub fn unusable(provider: &str) -> String {
        format!("{provider} didn't send a usable price. Try again later.")
    }
    pub fn unreachable(provider: &str) -> String {
        format!("Couldn't reach {provider}. Check your internet connection and try again.")
    }
}

use rust_decimal::Decimal;
use serde_json::Value;
use std::str::FromStr;

const BASE_URL: &str = "https://www.alphavantage.co/query";

/// Alpha Vantage's free-tier cap, confirmed from their own pricing page —
/// commands.rs checks this against `Store::live_price_requests_used_today`
/// before every request so this app stops pulling data on its own once the
/// budget is spent, rather than waiting to be told no by the API.
pub const ALPHA_VANTAGE_DAILY_LIMIT: i64 = 25;

/// Fetches the current price for `symbol` using `api_key`. `Ok(None)` means
/// Alpha Vantage recognized the request but has no data for that symbol
/// (almost always an invalid/unknown ticker) — that is *not* an error, and
/// callers should treat it as "nothing to update," not "retry."
pub async fn fetch_quote(client: &reqwest::Client, api_key: &str, symbol: &str) -> Result<Option<Decimal>, String> {
    fetch_quote_from(client, api_key, symbol, BASE_URL).await
}

// Private transport seam: production always uses BASE_URL; tests use a loopback fixture.
async fn fetch_quote_from(client: &reqwest::Client, api_key: &str, symbol: &str, base_url: &str) -> Result<Option<Decimal>, String> {
    let response = client
        .get(base_url)
        .query(&[("function", "GLOBAL_QUOTE"), ("symbol", symbol), ("apikey", api_key)])
        .send()
        .await
        .map_err(|_| message::unreachable("Alpha Vantage"))?;
    let body = response.text().await.map_err(|_| message::unusable("Alpha Vantage"))?;
    parse_global_quote_response(&body)
}

/// Parses a `GLOBAL_QUOTE` response body. Pure and network-free on purpose
/// so the tricky part — Alpha Vantage's response shapes — is fully unit
/// tested without hitting the network (`fetch_quote`'s own HTTP round trip
/// is the one part of this module that isn't, the same kind of gap this
/// project already accepts for `relocate_data_file`'s native folder picker).
///
/// **The quirk this exists to handle**: rate-limit and invalid-key
/// responses come back as HTTP 200 with a JSON body carrying a `"Note"`,
/// `"Information"`, or `"Error Message"` key instead of `"Global Quote"` —
/// there's no HTTP-level error to catch. Treating those as a plain miss
/// (falling straight through to `Ok(None)`) would make a rate limit or a
/// typo'd API key look identical to "this symbol doesn't exist," so they're
/// checked first and surfaced as distinct, readable errors.
pub fn parse_global_quote_response(body: &str) -> Result<Option<Decimal>, String> {
    let value: Value = serde_json::from_str(body).map_err(|_| message::unusable("Alpha Vantage"))?;

    if let Some(note) = value.get("Note").and_then(Value::as_str) {
        eprintln!("Alpha Vantage sent a note: {note}");
        return Err(message::rate_limited("Alpha Vantage"));
    }
    if let Some(info) = value.get("Information").and_then(Value::as_str) {
        eprintln!("Alpha Vantage sent information: {info}");
        return Err(message::rate_limited("Alpha Vantage"));
    }
    if let Some(err) = value.get("Error Message").and_then(Value::as_str) {
        eprintln!("Alpha Vantage reported an error: {err}");
        return Err(message::unusable("Alpha Vantage"));
    }

    let quote = match value.get("Global Quote").and_then(Value::as_object) {
        Some(obj) if !obj.is_empty() => obj,
        _ => return Ok(None), // recognized shape, but no data — unknown/invalid symbol
    };

    let price = quote
        .get("05. price")
        .and_then(Value::as_str)
        .ok_or_else(|| "Alpha Vantage's response was missing a price field".to_string())?;
    Decimal::from_str(price).map(Some).map_err(|_| message::unusable("Alpha Vantage"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// VS-51: a failed price never shows the provider's raw reply, an HTTP status code or network-library text, and every
    /// provider says the same plain thing for the same kind of problem.
    #[test]
    fn price_errors_are_plain_words_for_every_provider() {
        const RAW: &str = r#"{"error":"RAW_PROVIDER_REPLY 9f3a"}"#;
        let clean = |message: &str, provider: &str| {
            assert!(
                !message.contains("RAW_PROVIDER_REPLY") && !message.contains('{'),
                "raw reply leaked: {message}"
            );
            assert!(
                !message.contains("HTTP") && !["401", "429", "500", "502"].iter().any(|code| message.contains(code)),
                "status leaked: {message}"
            );
            assert!(message.contains(provider), "{message} should name {provider}");
        };
        let tickers = vec!["MSFT".to_string()];
        type Parse = Box<dyn Fn(u16, &str) -> Result<(), String>>;
        let cases: Vec<(&str, Parse)> = vec![
            (
                "Finnhub",
                Box::new(|status, body| finnhub::parse_quote_response(status, body).map(|_| ())),
            ),
            (
                "Twelve Data",
                Box::new(|status, body| twelve_data::parse_quote_response(status, body).map(|_| ())),
            ),
            (
                "StockData.org",
                Box::new(move |status, body| stockdata::parse_quotes_response(status, body, &tickers).map(|_| ())),
            ),
        ];
        for (provider, parse) in &cases {
            let key = parse(401, RAW).unwrap_err();
            clean(&key, provider);
            assert_eq!(
                key,
                format!("{provider} didn't accept your API key. Check it in Settings → Live stock prices.")
            );
            let limit = parse(429, RAW).unwrap_err();
            clean(&limit, provider);
            assert_eq!(limit, format!("{provider}'s limit on price requests was reached. Try again later."));
            for (status, body) in [(500, RAW), (502, "<html>Bad gateway</html>"), (200, "not json")] {
                let other = parse(status, body).unwrap_err();
                clean(&other, provider);
                assert_eq!(other, format!("{provider} didn't send a usable price. Try again later."));
            }
        }
        // A 200 reply carrying the provider's own error text must not echo it.
        let finnhub_error = finnhub::parse_quote_response(200, r#"{"error":"Invalid API key"}"#).unwrap_err();
        clean(&finnhub_error, "Finnhub");
        assert_eq!(finnhub_error, "Finnhub didn't send a usable price. Try again later.");
        assert!(!finnhub_error.contains("Invalid API key"));
        for (field, text) in [
            ("Error Message", "the parameter apikey is invalid"),
            ("Note", "RAW_PROVIDER_REPLY Note"),
            ("Information", "RAW_PROVIDER_REPLY Info"),
        ] {
            let message = parse_global_quote_response(&format!(r#"{{"{field}":"{text}"}}"#)).unwrap_err();
            clean(&message, "Alpha Vantage");
            assert!(!message.contains(text), "provider text leaked: {message}");
        }
        let alpha_error = parse_global_quote_response(r#"{"Error Message":"the parameter apikey is invalid"}"#).unwrap_err();
        assert_eq!(alpha_error, "Alpha Vantage didn't send a usable price. Try again later.");
        let alpha = parse_global_quote_response("not json").unwrap_err();
        clean(&alpha, "Alpha Vantage");
        assert_eq!(alpha, "Alpha Vantage didn't send a usable price. Try again later.");
    }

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
        server.finish(&[("function", "GLOBAL_QUOTE"), ("symbol", "MSFT"), ("apikey", "QA_SECRET_KEY_DO_NOT_SHOW")]);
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
    async fn native_quote_http_alpha_errors_and_success_preserve_request() {
        let client = crate::live_prices::quote_http_fixture::client();
        for (status, body, expected_error) in [
            (200, r#"{"Note":"fixture rate limit"}"#, Some("limit on price requests was reached")),
            (
                200,
                r#"{"Information":"fixture information"}"#,
                Some("limit on price requests was reached"),
            ),
            (200, r#"{"Error Message":"fixture invalid key"}"#, Some("didn't send a usable price")),
            (403, "forbidden", Some("didn't send a usable price")),
            (429, r#"{"Note":"fixture limit"}"#, Some("limit on price requests was reached")),
            (500, "not json", Some("didn't send a usable price")),
            (200, r#"{"Global Quote":{"05. price":"123.45"}}"#, None),
        ] {
            let server = crate::live_prices::quote_http_fixture::QuoteServer::new(status, body);
            let result = fetch_quote_from(&client, "qa key&?", "MS FT&?", &server.url).await;
            if let Some(message) = expected_error {
                assert!(result.unwrap_err().contains(message));
            } else {
                assert_eq!(result.unwrap(), Some(Decimal::from_str("123.45").unwrap()));
            }
            server.finish(&[("function", "GLOBAL_QUOTE"), ("symbol", "MS FT&?"), ("apikey", "qa key&?")]);
        }
    }

    #[test]
    fn parse_global_quote_response_returns_price_from_a_successful_response() {
        let body = r#"{
            "Global Quote": {
                "01. symbol": "GOOGL",
                "02. open": "174.0000",
                "03. high": "176.5000",
                "04. low": "173.8000",
                "05. price": "175.5000",
                "06. volume": "12345678",
                "07. latest trading day": "2026-08-28",
                "08. previous close": "174.2000",
                "09. change": "1.3000",
                "10. change percent": "0.7462%"
            }
        }"#;

        let price = parse_global_quote_response(body).unwrap();

        assert_eq!(price, Some("175.5000".parse().unwrap()));
    }

    #[test]
    fn parse_global_quote_response_returns_none_for_an_empty_quote_object() {
        let body = r#"{ "Global Quote": {} }"#;

        let price = parse_global_quote_response(body).unwrap();

        assert_eq!(price, None);
    }

    #[test]
    fn parse_global_quote_response_error_matrix() {
        struct Case {
            label: &'static str,
            body: &'static str,
            expected_substring: Option<&'static str>,
        }
        let cases = [
            Case {
                label: "rate limit Note field",
                body: r#"{ "Note": "Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day." }"#,
                expected_substring: Some("limit on price requests was reached"),
            },
            Case {
                label: "rate limit Information field",
                body: r#"{ "Information": "Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day." }"#,
                expected_substring: Some("limit on price requests was reached"),
            },
            Case {
                label: "invalid api key Error Message field",
                body: r#"{ "Error Message": "the parameter apikey is invalid" }"#,
                expected_substring: Some("didn't send a usable price"),
            },
            Case {
                label: "malformed json",
                body: "not json at all",
                expected_substring: None,
            },
        ];

        for case in cases {
            let result = parse_global_quote_response(case.body);
            assert!(result.is_err(), "case: {}", case.label);
            if let Some(substring) = case.expected_substring {
                assert!(result.unwrap_err().contains(substring), "case: {}", case.label);
            }
        }
    }
}
