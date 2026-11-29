import LeagueHub from "@/components/LeagueHub";

export default function TheRedraftPage() {
  const pages = [
    {
      title: "Standings",
      description: "Current season standings and team records",
      href: "/standings",
      label: "Current form",
      section: "season" as const,
    },
    {
      title: "Head-to-Head Records",
      description: "All-time win/loss records between teams",
      href: "/head-to-head",
      label: "Rivalries",
      section: "archive" as const,
    },
    {
      title: "Weekly High Scores",
      description: "Top 20 single-week team performances",
      href: "/weekly-high-scores",
      label: "Scoreboard",
      section: "archive" as const,
    },
    {
      title: "Weekly Newsletter",
      description: "Matchup stories, power rankings, and league awards",
      href: "/newsletter",
      label: "League dispatch",
      section: "season" as const,
    },
    {
      title: "The Injury Report",
      description: "Weekly NFL injury reports with Redraft roster and draft context",
      href: "/the-redraft/injury-report",
      label: "The medical room",
      section: "season" as const,
    },
    {
      title: "Player High Scores",
      description: "Best individual player performances",
      href: "/player-high-scores",
      label: "Game breakers",
      section: "archive" as const,
    },
    {
      title: "League History",
      description: "All-time points for & against",
      href: "/league-history",
      label: "The archive",
      section: "archive" as const,
    },
    {
      title: "Champion's Corner",
      description: "Hall of fame trophy cabinet",
      href: "/history",
      label: "Champions",
      section: "archive" as const,
    },
    {
      title: "The Record Book",
      description: "All-time highs, historic stinkers, streaks and lineup receipts",
      href: "/the-redraft/records",
      label: "Fame & shame",
      section: "archive" as const,
    },
    {
      title: "Draft Analysis",
      description: "Draft board and performance analysis",
      href: "/the-redraft/draft-analysis",
      label: "War room",
      section: "season" as const,
    },
    {
      title: "Ladbrokes",
      description: "Bet on this week's matchups",
      href: "/ladbrokes",
      label: "The book",
      section: "extras" as const,
    },
    {
      title: "Spin the Wheel",
      description: "Weekly winner scenario selector",
      href: "/spin-the-wheel",
      label: "Chaos engine",
      section: "extras" as const,
    },
    {
      title: "THE POWER",
      description: "Track the rubber duck holder",
      href: "/the-power",
      label: "The curse",
      section: "extras" as const,
    },
    {
      title: "CASH MONEY",
      description: "Season prize board and weekly payouts",
      href: "/the-redraft/cash-money",
      label: "Payouts",
      section: "extras" as const,
    },
    {
      title: "Vids",
      description: "Season highlights, pressers, and exclusive content",
      href: "/the-redraft/vids",
      label: "Highlights",
      section: "extras" as const,
    },
    {
      title: "Lowest Scorer: Step Up",
      description: "The weekly dance-forfeit tracker and evidence locker",
      href: "/the-redraft/lowest-scorer",
      label: "Dance floor",
      section: "extras" as const,
    }
  ];

  return <LeagueHub name="Left, Down, Wide to the Right, Up" format="PlayStation Redraft" monogram="PS" tone="redraft" statement="Enter the combination. Set the lineup. No continues when the waiver wire runs dry." features={pages} />;
}
