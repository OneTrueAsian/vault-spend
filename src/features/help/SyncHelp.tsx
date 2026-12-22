import "./SyncHelp.css";
import allow from "./sync/computer-5-allow.jpg";
import approve from "./sync/computer-4-approve.jpg";
import enable from "./sync/computer-2-enable.jpg";
import pairCode from "./sync/computer-3-pair-code.jpg";
import phonePair from "./sync/phone-pair.jpg";
import phoneStart from "./sync/phone-start.jpg";
import phoneSync from "./sync/phone-sync.jpg";
import setUp from "./sync/computer-1-set-up.jpg";

function Shot({ src, alt }: { src: string; alt: string }) {
  return <img className="sync-help-shot" src={src} alt={alt} loading="lazy" />;
}

/** The same steps on the computer and the phone: whoever is reading has to do some on each. */
export function SyncHelpSteps() {
  return (
    <>
      <p>
        The Vault Spend phone app keeps its own copy of your data and keeps it in step with your computer over your
        home Wi-Fi. Nothing goes to the internet. Keep both on the same Wi-Fi, with Vault Spend open and your profile
        unlocked on the computer.
      </p>
      <h3>Once, on your computer: turn on the connection</h3>
      <ol>
        <li>
          Open <strong>Settings → Data → Mobile snapshots</strong> and choose <strong>Set up a phone</strong>.
          <Shot src={setUp} alt="Mobile snapshots on the computer, with the Set up a phone button" />
        </li>
        <li>
          Follow the guide to <strong>Enable your local connection</strong>, choose{" "}
          <strong>Enable and show setup code</strong>, then <strong>Close guide</strong>. The later certificate steps
          are only for a phone's web browser; the phone app doesn't need them.
          <Shot src={enable} alt="The guide's Enable your local connection step on the computer" />
        </li>
        <li>
          Choose <strong>Pair the phone app</strong>. A square code appears. It lasts 5 minutes; choose the button
          again for a new one.
          <Shot src={pairCode} alt="The Pair the phone app button and its square code on the computer (code blurred)" />
        </li>
      </ol>
      <h3>Then, on your phone</h3>
      <ol start={4}>
        <li>
          On a new install, choose <strong>Connect to my computer</strong>. If you already use the app, open the menu,
          then <strong>Settings → Data</strong>, and find <strong>Your computer</strong>.
          <Shot src={phoneStart} alt="The first screen on a new phone, with Connect to my computer" />
        </li>
        <li>
          Choose <strong>Scan the code</strong>, let the app use the camera and point it at the computer's screen. If
          you can't scan it, paste the code into <strong>Pairing code</strong> and choose{" "}
          <strong>Pair with computer</strong>.
          <Shot src={phonePair} alt="The Your computer card on the phone, with Scan the code and Pairing code" />
        </li>
      </ol>
      <h3>Back on your computer: say yes</h3>
      <ol start={6}>
        <li>
          At <strong>Approve this phone?</strong>, tick the profiles to share and choose <strong>Approve phone</strong>.
          The phone then copies your data.
          <Shot src={approve} alt="The Approve this phone? box on the computer, with a profile ticked and Approve phone" />
        </li>
        <li>
          To send changes made on the phone back to the computer, find the phone under <strong>Approved phones</strong>,
          choose <strong>Allow changes from this phone</strong> and confirm. Without this the phone only receives.
          <Shot src={allow} alt="The approved phone on the computer, with Allow changes from this phone" />
        </li>
      </ol>
      <h3>From then on</h3>
      <ul>
        <li>
          Your computer's data arrives on the phone as its own profile, marked <strong>(from computer)</strong>.
          Anything you had already entered on the phone stays in its own profile and isn't synced.
        </li>
        <li>
          Syncing is automatic while the phone app is open with that profile: changes made on either one show up on
          the other, usually within half a minute. The phone's screen may refresh when changes arrive. If the phone app
          is closed or away from home, it catches up the next time you open it on the same Wi-Fi.
        </li>
        <li>
          To sync straight away, open <strong>Settings → Data → Your computer</strong> and choose{" "}
          <strong>Sync now</strong>.
          <Shot src={phoneSync} alt="The Your computer card on a paired phone, with Sync now" />
        </li>
        <li>
          If the same thing was changed on both, the phone shows both and asks which to keep. A few changes can only be
          made on the computer, and the app says so.
        </li>
        <li>
          To stop, choose <strong>Forget this computer</strong> on the phone, or <strong>Revoke phone</strong> on the
          computer. Copies already saved on the phone stay there.
        </li>
      </ul>
    </>
  );
}
