import { bracketTeams, type Predictions, type Tournament, type TournamentStructure } from "@/lib/ladbrokes-postseason-bracket";
import type { PostseasonTeam } from "@/lib/ladbrokes-postseason";
import { championshipArtwork, poopArtwork, svgDataUrl } from "./postseason-artwork";

const WIDTH = 1920;
const HEIGHT = 1080;
const NODE_WIDTH = 338;
const ROW_HEIGHT = 80;
const ROW_GAP = 12;

function rounded(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", maxWidth?: number) {
  context.font = `700 ${size}px ${getComputedStyle(document.body).getPropertyValue("--font-display") || "sans-serif"}`;
  context.fillStyle = color;
  context.textAlign = align;
  context.fillText(text, x, y, maxWidth);
}

function connector(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string) {
  const middle = (x1 + x2) / 2;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(middle, y1);
  context.lineTo(middle, y2);
  context.lineTo(x2, y2);
  context.strokeStyle = color;
  context.lineWidth = 3;
  context.stroke();
}

export async function downloadBracket(season: string, manager: string, tournament: Tournament, structure: TournamentStructure, teams: PostseasonTeam[], picks: Predictions): Promise<number> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create bracket image.");

  const isPoop = tournament === "poop";
  const accent = isPoop ? "#b9c877" : "#eacb80";
  const muted = isPoop ? "#7f9062" : "#9b865e";
  const darkAccent = isPoop ? "#4c5c37" : "#67512d";
  const avatarEntries = await Promise.all(teams.map(async (team) => [
    team.rosterId,
    team.avatar ? await loadImage(`/api/ladbrokes/postseason/avatar?season=${encodeURIComponent(season)}&rosterId=${team.rosterId}`) : null,
  ] as const));
  const avatars = Object.fromEntries(avatarEntries);
  const teamById = Object.fromEntries(teams.map((team) => [team.rosterId, team]));
  const missingAvatars = teams.filter((team) => team.avatar && !avatars[team.rosterId]).length;
  const artwork = await loadImage(svgDataUrl(isPoop ? poopArtwork : championshipArtwork));
  if (!artwork) throw new Error("Unable to load the bracket trophy artwork.");

  // Layered lighting and an etched frame keep the export independent of the page layout.
  const background = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, "#07131c");
  background.addColorStop(0.5, isPoop ? "#162019" : "#172027");
  background.addColorStop(1, "#07121b");
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const glow = context.createRadialGradient(WIDTH / 2, 410, 20, WIDTH / 2, 430, 680);
  glow.addColorStop(0, isPoop ? "rgba(151,168,91,.18)" : "rgba(222,178,89,.20)");
  glow.addColorStop(0.55, isPoop ? "rgba(100,125,70,.06)" : "rgba(192,148,74,.06)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.strokeStyle = isPoop ? "rgba(186,201,133,.18)" : "rgba(234,203,128,.18)";
  context.lineWidth = 2;
  context.strokeRect(22, 22, WIDTH - 44, HEIGHT - 44);
  context.strokeStyle = "rgba(255,255,255,.035)";
  for (let x = -HEIGHT; x < WIDTH; x += 38) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x + HEIGHT, HEIGHT);
    context.stroke();
  }
  for (let i = 0; i < 80; i++) {
    const x = 35 + ((i * 193 + 61) % 1850);
    const y = 220 + ((i * 131 + 31) % 780);
    context.fillStyle = i % 4 === 0 ? `${accent}55` : `${accent}22`;
    context.fillRect(x, y, i % 4 === 0 ? 2 : 1, i % 4 === 0 ? 2 : 1);
  }

  label(context, "THE MAIN LEAGUES", 65, 72, 26, accent);
  label(context, "LADBROKES  /  POSTSEASON", 65, 100, 19, "#a9b5b9");
  label(context, `${season}  /  ${manager.toUpperCase()}`, WIDTH - 65, 72, 24, accent, "right", 540);
  label(context, "PREDICTION SERIES", WIDTH - 65, 100, 19, "#a9b5b9", "right");
  context.strokeStyle = `${accent}66`;
  context.beginPath();
  context.moveTo(65, 119);
  context.lineTo(WIDTH - 65, 119);
  context.stroke();
  label(context, isPoop ? "THE POOP BOWL" : "THE CHAMPIONSHIP", WIDTH / 2, 187, 66, "#f7f3e8", "center");
  label(context, "THE ROAD TO THE FINAL", WIDTH / 2, 221, 22, accent, "center");

  const opening = structure.matches.filter((match) => match.round === 1);
  const semis = structure.matches.filter((match) => match.round === 2);
  const final = structure.matches.find((match) => match.round === 3);
  if (opening.length !== 2 || semis.length !== 2 || !final) throw new Error("Unable to export an incomplete tournament structure.");
  const [openingLeft, openingRight] = opening;
  const teamSlots = (match: typeof final) => bracketTeams(match, picks, structure);
  const semiLeft = semis.find((match) => teamSlots(match).includes(picks[String(openingLeft.id)]))
    ?? semis.find((match) => match.slots.some((slot) => "match" in slot && slot.match === openingLeft.id))
    ?? semis[0];
  const semiRight = semis.find((match) => match.id !== semiLeft.id)!;
  const nodes = [
    { match: openingLeft, x: 48, y: 315 },
    { match: semiLeft, x: 416, y: 518 },
    { match: semiRight, x: 1166, y: 518 },
    { match: openingRight, x: 1534, y: 315 },
    { match: final, x: 791, y: 839 },
  ];
  const rowY = (y: number, index: number) => y + index * (ROW_HEIGHT + ROW_GAP) + ROW_HEIGHT / 2;
  const drawPath = (from: typeof nodes[number], to: typeof nodes[number], fromRight: boolean, toRight: boolean) => {
    const selected = picks[String(from.match.id)];
    const sourceIndex = teamSlots(from.match).indexOf(selected);
    const targetIndex = teamSlots(to.match).indexOf(selected);
    if (sourceIndex < 0 || targetIndex < 0) return;
    connector(context, fromRight ? from.x + NODE_WIDTH : from.x, rowY(from.y, sourceIndex),
      toRight ? to.x + NODE_WIDTH : to.x, rowY(to.y, targetIndex), `${accent}99`);
  };
  drawPath(nodes[0], nodes[1], true, false);
  drawPath(nodes[3], nodes[2], false, true);
  drawPath(nodes[1], nodes[4], true, false);
  drawPath(nodes[2], nodes[4], false, true);

  const avatar = (id: number, x: number, y: number, radius: number) => {
    const image = avatars[String(id)];
    context.save();
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = "#34434a";
    context.fill();
    context.clip();
    if (image) context.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
    else label(context, (teamById[id]?.team || "?").slice(0, 1).toUpperCase(), x, y + radius * .35, radius, "#e4eceb", "center");
    context.restore();
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.strokeStyle = `${accent}88`;
    context.lineWidth = 2;
    context.stroke();
  };

  for (const { match, x, y } of nodes) {
    teamSlots(match).forEach((id, index) => {
      const top = y + index * (ROW_HEIGHT + ROW_GAP);
      const team = id === null ? null : teamById[id];
      const selected = id !== null && picks[String(match.id)] === id;
      rounded(context, x, top, NODE_WIDTH, ROW_HEIGHT, 8);
      context.fillStyle = selected ? "#263230" : "#101c25";
      context.fill();
      context.strokeStyle = selected ? `${accent}bb` : "#42515a";
      context.lineWidth = selected ? 2 : 1;
      context.stroke();
      if (selected) {
        context.fillStyle = accent;
        context.fillRect(x, top + 12, 4, ROW_HEIGHT - 24);
      }
      if (id !== null) avatar(id, x + 43, top + 40, 27);
      label(context, team?.team || "TBD", x + 82, top + 34, 25, team ? "#f5f4ed" : "#738189", "left", NODE_WIDTH - 100);
      context.font = `600 18px ${getComputedStyle(document.body).getPropertyValue("--font-body") || "sans-serif"}`;
      context.textAlign = "left";
      context.fillStyle = "#b5c1c2";
      context.fillText(team?.manager || "Awaiting pick", x + 82, top + 59, NODE_WIDTH - 100);
    });
  }

  label(context, "OPENING ROUND  /  WEEK 15", 48, 289, 22, muted);
  label(context, "OPENING ROUND  /  WEEK 15", 1872, 289, 22, muted, "right");
  label(context, "SEMIFINAL  /  WEEK 16", 416, 493, 22, muted);
  label(context, "SEMIFINAL  /  WEEK 16", 1504, 493, 22, muted, "right");
  label(context, "THE FINAL  /  WEEK 17", WIDTH / 2, 815, 23, accent, "center");

  context.save();
  context.shadowColor = isPoop ? "rgba(167,190,103,.35)" : "rgba(235,195,108,.38)";
  context.shadowBlur = 55;
  context.drawImage(artwork, 712, 260, 496, 238);
  context.restore();
  const champion = picks[String(final.id)];
  const winner = champion === undefined ? null : teamById[champion];
  label(context, "PREDICTED CHAMPION", WIDTH / 2, 559, 22, accent, "center");
  if (champion !== undefined && winner) {
    avatar(champion, WIDTH / 2, 630, 48);
    label(context, winner.team, WIDTH / 2, 720, 37, "#f7f3e8", "center", 450);
    label(context, winner.manager.toUpperCase(), WIDTH / 2, 750, 21, muted, "center", 450);
  } else {
    label(context, "YOUR PICK AWAITS", WIDTH / 2, 650, 32, "#f7f3e8", "center");
  }

  context.strokeStyle = `${darkAccent}bb`;
  context.beginPath();
  context.moveTo(65, 1024);
  context.lineTo(1855, 1024);
  context.stroke();
  label(context, "FOURTH & FOREVER", 65, 1054, 18, muted);
  label(context, "THE POSTSEASON SPECIAL  /  BRAGGING RIGHTS PENDING", 1855, 1054, 18, muted, "right");

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Unable to create bracket image.");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ladbrokes-${season}-${tournament}-${manager.replace(/[^a-z0-9_-]+/gi, "-")}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return missingAvatars;
}
