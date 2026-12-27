import LegalPage, { AccountLink, ContactLink } from '../components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        Mousetail is an independent espresso logbook at mousetail.app. This page explains what it
        collects, why, who else handles it, and how to delete it. Questions go to <ContactLink />.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your account.</strong> Your email address, your name, and how you sign in (a
          password, or Google or Apple). Clerk handles sign-in for us. If you set a username or
          choose to show your real name, we keep that too.
        </li>
        <li>
          <strong>What you log.</strong> Shots, coffees and their bags, grinders, machines, brew
          profiles, notes and coffee photos. Photos are shrunk in your browser before upload, which
          also strips location data.
        </li>
        <li>
          <strong>Your Fellow connection, if you make one.</strong> Your Fellow email and the
          devices on that account. Your Fellow password goes straight to Fellow to sign in and is
          not stored. We keep the sign-in tokens Fellow returns, encrypted.
        </li>
        <li>
          <strong>Model feature usage.</strong> Which feature you used, when, and how much it cost,
          so we can apply daily limits.
        </li>
        <li>
          <strong>Network data.</strong> Your IP address reaches our hosting providers with every
          request. We use it in memory to limit request rates and do not store it in our database.
        </li>
        <li>
          <strong>Page visits.</strong> Cloudflare adds a small script to our pages that measures
          visits: the address of the page, the site that sent you, how fast the page loaded, and
          your country, browser, operating system and device type. We do not link this to your
          account.
        </li>
      </ul>

      <h2>Cookies and browser storage</h2>
      <p>
        Clerk sets the cookies that keep you signed in. Mousetail stores your theme, colour,
        sidebar, dismissed notes and whether you have finished Getting started in your browser.
        There are no analytics, advertising or tracking cookies. Cloudflare says its page
        measurement stores nothing in your browser.
      </p>

      <h2>How we use it</h2>
      <p>
        Only to run Mousetail: to show your log, coach your next shot, run the features you ask for,
        keep the service secure, see which pages are used and how fast they load, and answer you
        when you write. We do not sell your data, show ads, or use it for anything else.
      </p>

      <h2>What other people see</h2>
      <p>
        Coffees and profiles you share are public: anyone can see them, signed in or not, and they
        appear on Explore. They carry your initials, your username, or your real name if you choose
        it on <AccountLink />. Everything else is private to you.
      </p>

      <h2>Who else handles it</h2>
      <ul>
        <li>
          <strong>Clerk</strong> runs sign-in and holds your email, name and sign-in methods.
        </li>
        <li>
          <strong>Fly.io</strong> hosts the app and its database in the United States.
        </li>
        <li>
          <strong>Tigris</strong> stores database backups.
        </li>
        <li>
          <strong>Cloudflare</strong> sits in front of mousetail.app and passes every request on,
          measures page visits, and forwards mail sent to <ContactLink />.
        </li>
        <li>
          <strong>Anthropic</strong> receives data only when you use a model feature: the bag text,
          roaster page or photo you give us when reading a bag, or a coffee&apos;s details and your
          flavour goal when asking for a profile. A photo you scan is shrunk in your browser first,
          which strips location data. When you paste a roaster link, our server fetches that page,
          not your browser.
        </li>
        <li>
          <strong>Fellow</strong> receives your Fellow sign-in and the profiles you send, only if
          you connect your Fellow account.
        </li>
      </ul>
      <p>Each handles the data under its own privacy policy.</p>

      <h2>Keeping and deleting it</h2>
      <p>
        We keep your data until you delete it. <strong>Delete account</strong> on <AccountLink />{' '}
        erases your log, coffees, photos, profiles, anything you shared, your Fellow connection and
        your sign-in at once. Copies others made of coffees you shared are theirs and stay. Our
        backups hold a copy for up to two days before it expires. Disconnecting Fellow deletes its
        tokens from Mousetail straight away.
      </p>

      <h2>Your choices</h2>
      <p>
        Wherever you live, you can ask for a copy of your data, ask us to correct it, or ask us to
        delete it by writing to <ContactLink />. You can also edit or delete anything you logged
        yourself at any time.
      </p>

      <h2>Security</h2>
      <p>
        All traffic is encrypted in transit, and Fellow tokens are encrypted at rest. No system is
        perfectly secure; if a breach affects your data, we will tell you.
      </p>

      <h2>Age</h2>
      <p>
        Mousetail is not for anyone under 16. If you believe someone under 16 has an account, write
        to <ContactLink /> and we will delete it.
      </p>

      <h2>Changes</h2>
      <p>
        When this policy changes, the date at the top changes too. If a change affects how your data
        is used, we will say so in the app before it takes effect.
      </p>

      <h2>Contact</h2>
      <p>
        Mousetail, <ContactLink />.
      </p>
    </LegalPage>
  );
}
