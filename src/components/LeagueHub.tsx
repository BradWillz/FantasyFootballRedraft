import Link from "next/link";

export type LeagueFeature = {
  title: string;
  description: string;
  href: string;
  label: string;
  section: "season" | "archive" | "extras";
};

type LeagueHubProps = {
  name: string;
  format: string;
  monogram: string;
  tone: "redraft" | "dynasty" | "bullrush";
  statement: string;
  features: LeagueFeature[];
};

export default function LeagueHub({
  name,
  format,
  monogram,
  tone,
  statement,
  features,
}: LeagueHubProps) {
  const sections = [
    { id: "season", number: "01", eyebrow: "Your season at a glance", title: "League central", description: "Follow the season, from the standings to the draft." },
    { id: "archive", number: "02", eyebrow: "The stories behind the scores", title: "Records & history", description: "The rivalries, milestones and champions worth remembering." },
    { id: "extras", number: "03", eyebrow: "Beyond the scoreboard", title: "The league lounge", description: "The games, traditions and moments that make this league yours." },
  ] as const;
  const populatedSections = sections
    .map((section) => ({ ...section, features: features.filter((feature) => feature.section === section.id) }))
    .filter((section) => section.features.length > 0);

  return (
    <main className={`league-hub league-hub--${tone}`}>
      <section className="league-hub__hero">
        <div className="league-hub__hero-inner">
          <div className="league-hub__copy">
            <Link href="/" className="league-hub__back">← All leagues</Link>
            <p className="eyebrow">{format} <span> / </span> League headquarters</p>
            <h1>{name}</h1>
            <p className="league-hub__statement">{statement}</p>
            <div className="league-hub__status">
              <span><i /> League headquarters</span>
              <span><b>{features.length}</b> places to explore</span>
            </div>
          </div>
          <div className="league-hub__identity" aria-hidden="true">
            <span className="league-hub__identity-label">Your league. Your legacy.</span>
            <span className="league-hub__crest">{monogram}</span>
            <strong>League headquarters</strong>
            <small>{format}</small>
          </div>
        </div>
      </section>

      <section className="playbook" aria-labelledby="playbook-title">
        <div className="playbook__heading">
          <div>
            <p className="eyebrow">Everything in one place</p>
            <h2 id="playbook-title">Make yourself at home.</h2>
          </div>
          <p>Find what you need, catch up on the stories, and settle a few old scores.</p>
        </div>
        <nav className="playbook__nav" aria-label="Explore league sections">
          <span>Jump to</span>
          {populatedSections.map((section) => (
            <a key={section.id} href={`#${section.id}`}>{section.title} <span aria-hidden="true">↘</span></a>
          ))}
        </nav>

        {populatedSections.map((section) => (
          <section key={section.id} id={section.id} className={`playbook-section playbook-section--${section.id}`} aria-labelledby={`${section.id}-title`}>
            <div className="playbook-section__heading">
              <div>
                <p className="eyebrow"><span>{section.number}</span> / {section.eyebrow}</p>
                <h3 id={`${section.id}-title`}>{section.title}</h3>
                <p>{section.description}</p>
              </div>
              <span className="playbook-section__count">{String(section.features.length).padStart(2, "0")} destinations</span>
            </div>
            <div className="playbook-section__grid">
              {section.features.map((feature) => (
                <Link key={feature.href} href={feature.href} className="playbook-card">
                  <span className="playbook-card__label">{feature.label}</span>
                  <div className="playbook-card__body">
                    <h4>{feature.title}</h4>
                    <p>{feature.description}</p>
                  </div>
                  <span className="playbook-card__arrow" aria-hidden="true">↗</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </section>
    </main>
  );
}