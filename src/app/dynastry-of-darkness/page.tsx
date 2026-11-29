import LeagueHub from "@/components/LeagueHub";

export default function DynastryOfDarknessPage() {
  const pages = [
    {
      title: "Standings",
      description: "Current season standings and team records",
      href: "/dynastry-of-darkness/standings",
      label: "Current form",
      section: "season" as const,
    },
    {
      title: "Head-to-Head Records",
      description: "All-time win/loss records between teams",
      href: "/dynastry-of-darkness/head-to-head",
      label: "Rivalries",
      section: "archive" as const,
    },
    {
      title: "Weekly High Scores",
      description: "Top 20 single-week team performances",
      href: "/dynastry-of-darkness/weekly-high-scores",
      label: "Scoreboard",
      section: "archive" as const,
    },
    {
      title: "Weekly Newsletter",
      description: "Matchup stories, power rankings, and playoff chances",
      href: "/dynastry-of-darkness/newsletter",
      label: "League dispatch",
      section: "season" as const,
    },
    {
      title: "Player High Scores",
      description: "Best individual player performances",
      href: "/dynastry-of-darkness/player-high-scores",
      label: "Game breakers",
      section: "archive" as const,
    },
    {
      title: "League History",
      description: "All-time points for & against",
      href: "/dynastry-of-darkness/league-history",
      label: "The archive",
      section: "archive" as const,
    },
    {
      title: "Champion's Corner",
      description: "Hall of fame trophy cabinet",
      href: "/dynastry-of-darkness/history",
      label: "Champions",
      section: "archive" as const,
    },
    {
      title: "Draft Analysis",
      description: "Draft board and performance analysis",
      href: "/dynastry-of-darkness/draft-analysis",
      label: "War room",
      section: "season" as const,
    },
    {
      title: "Trade History",
      description: "Every trade since day one, and who the picks became",
      href: "/dynastry-of-darkness/trade-history",
      label: "The ledger",
      section: "season" as const,
    }
  ];

  return <LeagueHub name="Dynastry Of Darkness" format="Wrestling Dynasty League" monogram="DOD" tone="dynasty" statement="Build the stable. Cut the promo. Take the belt and defend the dynasty for years." features={pages} />;
}
