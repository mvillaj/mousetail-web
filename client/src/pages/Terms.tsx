import { Link } from 'react-router-dom';
import LegalPage, { AccountLink, ContactLink } from '../components/LegalPage';

export default function Terms() {
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms cover your use of Mousetail at mousetail.app. By creating an account or using
        the service, you agree to them. The{' '}
        <Link className="link" to="/privacy">
          privacy policy
        </Link>{' '}
        explains how your data is handled.
      </p>

      <h2>Who can use it</h2>
      <p>
        You must be 16 or older. Keep your sign-in to yourself; you are responsible for what happens
        on your account.
      </p>

      <h2>The service</h2>
      <p>
        Mousetail is a free, independent project. It may change, pause or shut down, with or without
        notice. There is no guaranteed uptime, and you should not rely on it as the only record of
        anything important.
      </p>

      <h2>Your content</h2>
      <p>
        What you log stays yours. You give Mousetail permission to store, process and display it as
        needed to run the service. When you share a coffee or profile on Explore, you also let other
        users see it and make their own copies, which stay theirs if you later delete yours or your
        account. Only share what you have the right to share.
      </p>

      <h2>Acceptable use</h2>
      <p>Do not:</p>
      <ul>
        <li>post anything unlawful, infringing, abusive or misleading;</li>
        <li>
          try to break, overload, scrape or get around the limits of the service, or reach data that
          is not yours;
        </li>
        <li>use the model features for anything other than brewing coffee.</li>
      </ul>
      <p>We may remove content or suspend accounts that break these rules.</p>

      <h2>Model suggestions and brewing advice</h2>
      <p>
        The dial-in coach, bag reading and suggested profiles can be wrong. Check every value before
        you use it, and run your machine within its manufacturer&apos;s instructions and limits. You
        are responsible for what you brew and how you operate your equipment.
      </p>

      <h2>Fellow integration</h2>
      <p>
        Mousetail is not affiliated with, endorsed by or supported by Fellow Products. Fellow and
        Espresso Series 1 are their trademarks. The Fellow integration uses Fellow&apos;s private,
        undocumented API. It can stop working at any time, and sending a profile changes what is on
        your machine. You use it at your own risk and remain bound by Fellow&apos;s own terms.
      </p>

      <h2>Ending your account</h2>
      <p>
        You can delete your account at any time on <AccountLink />. We may suspend or close an
        account that breaks these terms or puts the service or other users at risk.
      </p>

      <h2>No warranty</h2>
      <p>
        Mousetail is provided as is and as available, without warranties of any kind, including
        fitness for a particular purpose, accuracy and uninterrupted operation.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the fullest extent the law allows, Mousetail is not liable for indirect, incidental or
        consequential damages, or for lost data, equipment damage or wasted coffee, arising from
        your use of the service. Its total liability for any claim is limited to US$50.
      </p>

      <h2>Open source</h2>
      <p>
        Mousetail&apos;s code is published under the GNU Affero General Public License v3. That
        licence covers the code; these terms cover the hosted service at mousetail.app.
      </p>

      <h2>Law</h2>
      <p>
        These terms are governed by the laws of the State of Georgia, USA, without regard to its
        conflict-of-law rules. Disputes go to the state or federal courts located in Georgia.
      </p>

      <h2>Changes</h2>
      <p>
        When these terms change, the date at the top changes too. For a change that affects your
        rights, we will say so in the app before it takes effect. Using Mousetail after that means
        you accept the new terms.
      </p>

      <h2>Contact</h2>
      <p>
        Mousetail, <ContactLink />.
      </p>
    </LegalPage>
  );
}
