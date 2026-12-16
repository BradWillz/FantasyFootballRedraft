"use client";

import { useEffect, useRef, useState } from "react";
import type { PostseasonTeam } from "@/lib/ladbrokes-postseason";
import { bracketTeams, cleanPredictions, predictionOutcome, type Predictions, type Tournament, type TournamentStructure } from "@/lib/ladbrokes-postseason-bracket";
import { championshipArtwork, poopArtwork, svgDataUrl } from "./postseason-artwork";
import styles from "./postseason.module.css";

type Props = {
  tournament: Tournament;
  structure: TournamentStructure;
  teams: PostseasonTeam[];
  picks: Predictions;
  actual: Predictions;
  editable: boolean;
  mode: "full" | "rounds";
  onChange: (picks: Predictions) => void;
};

export default function TournamentBracket({ tournament, structure, teams, picks, actual, editable, mode, onChange }: Props) {
  const [round, setRound] = useState<1 | 2 | 3>(1);
  const [fit, setFit] = useState(false);
  const [width, setWidth] = useState(1200);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scroll.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(scroll.current);
    return () => observer.disconnect();
  }, []);
  const poop = tournament === "poop";
  const ordered = [...structure.matches].sort((a, b) => a.round - b.round || a.id - b.id);
  const opening = ordered.filter((match) => match.round === 1);
  const semis = ordered.filter((match) => match.round === 2);
  const final = ordered.find((match) => match.round === 3)!;
  const selectedTeam = teams.find((team) => team.rosterId === picks[String(final.id)]);
  const matchByPosition = [opening[0], semis[0], final, semis[1], opening[1]];
  const matchNode = (match: typeof final) => {
    const options = bracketTeams(match, picks, structure);
    return <div className={styles.match} aria-label={`${match.round === 1 ? "Opening round" : match.round === 2 ? "Semi-final" : "Final"} matchup`}>
      <div className={styles.matchLabel}>{match.round === 1 ? "OPENING ROUND · WEEK 15" : match.round === 2 ? "SEMI-FINAL · WEEK 16" : "FINAL · WEEK 17"}</div>
      {options.map((rosterId, index) => {
        const team = teams.find((item) => item.rosterId === rosterId);
        const selected = rosterId != null && picks[String(match.id)] === rosterId;
        const outcome = selected ? predictionOutcome(structure, match, rosterId, actual) : null;
        return <button key={index} type="button" className={`${styles.team} ${selected ? styles.selected : ""} ${picks[String(match.id)] != null && !selected ? styles.eliminated : ""}`} disabled={!editable || !team || options.some((item) => item == null)} onClick={() => onChange(cleanPredictions(structure, { ...picks, [String(match.id)]: team!.rosterId }))}>
          {team?.avatar && <img className={styles.avatar} src={team.avatar} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
          <span className={styles.teamText}><strong>{team?.team ?? "Awaiting selection"}</strong><small>{team?.manager ?? "TBD"}{team && match.round === 2 && "team" in match.slots[index] ? " · BYE" : ""}</small></span>
          {selected && <span className={`${styles.pickMark} ${outcome === "correct" ? styles.correct : outcome === "incorrect" ? styles.incorrect : ""}`} aria-label={outcome === "pending" ? "Selected, awaiting result" : outcome === "correct" ? "Correct prediction" : "Incorrect prediction"}>{outcome === "incorrect" ? "×" : "✓"}</span>}
        </button>;
      })}
      {actual[String(match.id)] != null && <div className={styles.actual}>Actual: {teams.find((team) => team.rosterId === actual[String(match.id)])?.team}</div>}
    </div>;
  };
  return <div className={`${styles.bracket} ${poop ? styles.poop : styles.championship} ${mode === "rounds" ? styles.roundMode : ""}`}>
    <div className={styles.bracketIntro}><div><p>{poop ? "THE ROAD TO THE SHITTER" : "THE ROAD TO IMMORTALITY"}</p><h2>{poop ? "THE POOP BOWL" : "THE CHAMPIONSHIP"}</h2><span>{poop ? "Select the LOSER of each matchup to advance." : "Select the winner of each matchup to advance."}</span></div>{poop && <strong className={styles.losers}>LOSERS ADVANCE</strong>}</div>
    <div className={styles.fitControl}><button type="button" className={styles.button} aria-pressed={fit} onClick={() => setFit(!fit)}>{fit ? "Actual size" : "Fit to screen"}</button></div>
    <div ref={scroll} className={styles.diagramScroll}><div style={{ width: fit ? Math.min(width, 1200) : 1200, height: fit ? 620 * Math.min(width / 1200, 1) : 620, margin: "auto" }}><div className={styles.diagram} style={fit ? { transform: `scale(${Math.min(width / 1200, 1)})`, transformOrigin: "top left" } : undefined}>
      <svg className={styles.connectors} viewBox="0 0 1200 620" preserveAspectRatio="none" aria-hidden="true">{[["M245 200H270V300H290", opening[0].id], ["M955 200H930V300H910", opening[1].id], ["M515 320H550V460H490", semis[0].id], ["M685 320H650V460H710", semis[1].id]].map(([path, id]) => <path key={String(id)} d={String(path)} fill="none" stroke="currentColor" strokeWidth={picks[String(id)] ? 4 : 2} opacity={picks[String(id)] ? 1 : .45}/>)}</svg>
      <div className={styles.centre}><p>{selectedTeam ? poop ? "PREDICTED POOP BOWL CHAMPION" : "PREDICTED LEAGUE CHAMPION" : "THE MAIN LEAGUES"}</p><div className={styles.trophy}><img src={svgDataUrl(poop ? poopArtwork : championshipArtwork)} alt={poop ? "Poop Bowl toilet trophy" : "Main Leagues championship belt"} /></div>{selectedTeam && <>{selectedTeam.avatar && <img className={styles.championAvatar} src={selectedTeam.avatar} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }}/>}<strong>{selectedTeam.team}</strong><small>{selectedTeam.manager}</small></>}</div>
      {matchByPosition.map((match, index) => <div key={match.id} className={`${styles.diagramMatch} ${styles[`position${index}`]}`}>{matchNode(match)}</div>)}
    </div></div></div>
    <div className={styles.rounds}><div className={styles.roundNav}>{([1, 2, 3] as const).map((value) => <button key={value} type="button" aria-pressed={round === value} onClick={() => setRound(value)}>{value === 1 ? "Opening" : value === 2 ? "Semi-finals" : "Final"}</button>)}<span>{Object.keys(picks).length}/5 selected</span></div>{ordered.filter((match) => match.round === round).map((match) => <div key={match.id}>{matchNode(match)}</div>)}</div>
  </div>;
}
