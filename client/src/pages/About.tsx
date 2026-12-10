import { ContactLink, SOURCE_URL } from '../components/LegalPage';

export default function About() {
  return (
    <>
      <div className="page-head">
        <h1>About Mousetail</h1>
        <p>
          An espresso logbook and profile builder, built with the Fellow Espresso Series 1 in mind.
        </p>
      </div>

      <div className="about">
        <h2>What does it do?</h2>
        <p>
          At its core, Mousetail is a place to keep track of your espresso shots, what worked, and
          what didn't. I've also built a few tools to help with dialing in coffee and getting a
          little more out of the ES1.
        </p>
        <ul>
          <li>
            <strong>Dial-in suggestions.</strong> Not sure what to change for your next shot?
            Mousetail suggests one adjustment at a time, based on how your last shot turned out.
          </li>
          <li>
            <strong>Grind settings.</strong> Grinder settings are mapped to microns, making it
            easier to compare shots across different grinders.
          </li>
          <li>
            <strong>Coffee library.</strong> Keep track of the coffees you're brewing, share them
            with others, or discover new ones through Explore.
          </li>
          <li>
            <strong>Pressure profiles.</strong> Build custom extraction profiles for the ES1 and
            send them directly to your Fellow account if you choose to connect it.
          </li>
        </ul>

        <h2>Why I built it</h2>
        <p>
          Mousetail started as a personal project. I wanted a better way to keep track of my shots
          and experiment with pressure profiling on my ES1. Over time, I kept adding things I wanted
          to use myself and figured other people might find them useful too.
        </p>
        <p>
          Mousetail is open source, licensed under AGPL-3.0, and available on{' '}
          <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="link">
            GitHub
          </a>
          .
        </p>

        <h2>A note on Fellow</h2>
        <p>
          Mousetail is an independent project. I'm not affiliated with Fellow, and the app isn't
          officially endorsed or supported by them. Connecting your Fellow account is entirely
          optional.
        </p>

        <h2>A note on AI</h2>
        <p>
          I'm a software engineer, and Mousetail has also been a way for me to experiment with
          AI-assisted development using Claude Code.
        </p>
        <p>
          There are two features within the app itself that use AI: importing coffee details from a
          link and generating suggested pressure profiles. Both are optional. You can use the rest
          of Mousetail without either of them.
        </p>

        <h2>Contact</h2>
        <p>
          Found a bug, want a feature, or have a question? Write to <ContactLink />.
        </p>
      </div>
    </>
  );
}
