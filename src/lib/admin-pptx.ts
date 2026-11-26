/**
 * PowerPoint export of the survey results, in the site's "Night Majlis"
 * identity (night background, sand text, gold hairlines and kickers).
 *
 * Everything in the deck stays editable in PowerPoint, Keynote and Google
 * Slides: charts are native charts with their data embedded (right-click →
 * Edit Data), and every heading, number and table is a real text box or table,
 * never a picture.
 *
 * Server-only: pptxgenjs is used here from a route handler and must never be
 * imported from a client component.
 */
import PptxGenJS from "pptxgenjs";
import { questions, sections, site } from "@/data/survey";
import { INK, describeChart, sliceColors } from "@/lib/admin-charts";
import {
  ADMIN_TIME_ZONE_LABEL,
  computeSummary,
  dayKey,
  distributionsBySection,
  formatDayKey,
  formatDuration,
  formatPercent,
  formatSortableDateTime,
  responsesPerDay,
  textAnswers,
  type QuestionStat,
  type SectionStats,
} from "@/lib/admin-stats";
import type { StoredResponse } from "@/lib/responses";

/* ---------- identity ---------- */

/** pptxgenjs takes hex colours without the leading "#". */
const hex = (color: string) => color.replace("#", "").toUpperCase();

const C = {
  night: hex(INK.night),
  panel: hex(INK.panel),
  line: hex(INK.line),
  edge: hex(INK.edge),
  sand: hex(INK.sand),
  muted: hex(INK.muted),
  gold: hex(INK.gold),
  goldLight: hex(INK.goldLight),
};

/** Web fonts cannot travel in a deck; these are the closest widely installed ones. */
const SERIF = "Georgia";
const SANS = "Calibri";
const ARABIC = "Traditional Arabic";

/* ---------- layout (16:9, inches) ---------- */

const W = 13.333;
const H = 7.5;
const MX = 0.6;
const CONTENT_W = W - MX * 2;
const FOOTER_Y = 6.98;

const MASTER = "HUDHUD_NIGHT";
const COVER = "HUDHUD_COVER";

/** Short names for the questions, used where the full prompt would not fit. */
const TOPICS: Record<string, string> = {
  q1: "Age group",
  q2: "Occupation",
  q3: "Visits to museums & heritage sites",
  q4: "Familiarity with Yemeni heritage",
  q5: "Interest in visiting the centre",
  q6: "Heritage aspects to explore",
  q7: "Activities that add interest",
  q8: "Preferred visitor experience",
  q9: "Spaces the centre should include",
  q10: "Spatial arrangement",
  q11: "Comfortable seating & rest",
  q12: "Good lighting",
  q13: "Interior colour atmosphere",
  q14: "What might prevent a visit",
};

const topic = (stat: QuestionStat) => TOPICS[stat.id] ?? stat.prompt;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "17%": count / base, rounded half up the way a "0%" number format rounds it.
 * Pies plot count / base as their value with that format, so a table built
 * with this always shows the same figure as the pie beside it. (PowerPoint's
 * own "show percentage" labels use a different, undocumented rounding.)
 */
const wholePercent = (count: number, base: number) => (base > 0 ? `${Math.round((count * 100) / base)}%` : "0%");

/** Arabic or Urdu script: such a suggestion is laid out right to left. */
const RTL_SCRIPT = /[֐-ࣿיִ-﷿ﹰ-﻿]/;

type Slide = PptxGenJS.Slide;

/* ---------- shared pieces ---------- */

function defineMasters(pptx: PptxGenJS) {
  pptx.defineSlideMaster({
    title: MASTER,
    background: { color: C.night },
    objects: [
      {
        line: {
          x: MX,
          y: FOOTER_Y,
          w: CONTENT_W,
          h: 0,
          line: { color: C.gold, width: 0.75, transparency: 50 },
        },
      },
      {
        text: {
          text: `${site.name}  ·  SURVEY RESULTS`,
          options: {
            x: MX,
            y: FOOTER_Y + 0.06,
            w: 8,
            h: 0.34,
            fontFace: SANS,
            fontSize: 9,
            bold: true,
            color: C.muted,
            charSpacing: 3,
            margin: 0,
          },
        },
      },
    ],
    slideNumber: {
      x: W - MX - 1,
      y: FOOTER_Y + 0.06,
      w: 1,
      h: 0.34,
      fontFace: SANS,
      fontSize: 9,
      color: C.muted,
      align: "right",
    },
  });

  pptx.defineSlideMaster({ title: COVER, background: { color: C.night } });
}

/** Small spaced capitals in gold: the site's kicker. */
function kicker(slide: Slide, text: string, x: number, y: number, w: number, align: "left" | "right" | "center" = "left") {
  slide.addText(text.toUpperCase(), {
    x,
    y,
    w,
    h: 0.3,
    fontFace: SANS,
    fontSize: 11,
    bold: true,
    color: C.goldLight,
    charSpacing: 2.5,
    align,
    valign: "middle",
    margin: 0,
  });
}

function goldRule(slide: Slide, y: number, x = MX, w = CONTENT_W, transparency = 35) {
  slide.addShape("line", { x, y, w, h: 0, line: { color: C.gold, width: 1, transparency } });
}

/** Kicker + serif title + muted line + gold rule. Returns the y under the rule. */
function slideHeading(slide: Slide, eyebrow: string, title: string, note?: string): number {
  kicker(slide, eyebrow, MX, 0.42, CONTENT_W);
  slide.addText(title, {
    x: MX,
    y: 0.74,
    w: CONTENT_W,
    h: 0.72,
    fontFace: SERIF,
    fontSize: 30,
    color: C.sand,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
  let y = 1.5;
  if (note) {
    slide.addText(note, {
      x: MX,
      y,
      w: CONTENT_W,
      h: 0.32,
      fontFace: SANS,
      fontSize: 13,
      color: C.muted,
      valign: "middle",
      margin: 0,
    });
    y += 0.4;
  }
  goldRule(slide, y + 0.04);
  return y + 0.24;
}

/** A muted line in place of a chart or table that has nothing to show yet. */
function emptyNote(slide: Slide, text: string, y: number) {
  slide.addText(text, {
    x: MX,
    y,
    w: CONTENT_W,
    h: 0.5,
    fontFace: SANS,
    fontSize: 16,
    color: C.muted,
    valign: "middle",
    margin: 0,
  });
}

type Borders = [PptxGenJS.BorderProps, PptxGenJS.BorderProps, PptxGenJS.BorderProps, PptxGenJS.BorderProps];

/** Top, right, bottom, left: only a rule underneath. */
const cellBorder = (bottom: string, pt = 0.75): Borders => [
  { type: "none" },
  { type: "none" },
  { type: "solid", pt, color: bottom },
  { type: "none" },
];

const headerCell = (text: string, align: "left" | "right" = "left"): PptxGenJS.TableCell => ({
  text,
  options: {
    fontFace: SANS,
    fontSize: 10,
    bold: true,
    color: C.goldLight,
    fill: { color: C.panel },
    border: cellBorder(C.gold, 1),
    align,
    valign: "middle",
  },
});

const bodyCell = (
  text: string,
  options: { align?: "left" | "right"; color?: string; bold?: boolean; size?: number } = {},
): PptxGenJS.TableCell => ({
  text,
  options: {
    fontFace: SANS,
    fontSize: options.size ?? 13,
    bold: options.bold ?? false,
    color: options.color ?? C.sand,
    fill: { color: C.night },
    border: cellBorder(C.line),
    align: options.align ?? "left",
    valign: "middle",
  },
});

/* ---------- slides ---------- */

function addCoverSlide(pptx: PptxGenJS, count: number, exported: string) {
  const slide = pptx.addSlide({ masterName: COVER });

  slide.addText(site.arabicName, {
    x: MX,
    y: 1.05,
    w: CONTENT_W,
    h: 0.95,
    fontFace: ARABIC,
    fontSize: 48,
    bold: true,
    color: C.goldLight,
    align: "center",
    valign: "middle",
    rtlMode: true,
    lang: "ar-SA",
    margin: 0,
  });
  kicker(slide, site.name, MX, 2.08, CONTENT_W, "center");
  slide.addText("Survey Results", {
    x: MX,
    y: 2.55,
    w: CONTENT_W,
    h: 1.15,
    fontFace: SERIF,
    fontSize: 60,
    color: C.sand,
    align: "center",
    valign: "middle",
    margin: 0,
  });
  slide.addText(site.tagline, {
    x: MX,
    y: 3.72,
    w: CONTENT_W,
    h: 0.45,
    fontFace: SANS,
    fontSize: 20,
    color: C.muted,
    align: "center",
    valign: "middle",
    margin: 0,
  });
  goldRule(slide, 4.55, W / 2 - 2.2, 4.4, 20);
  slide.addText(site.kicker, {
    x: MX,
    y: 4.8,
    w: CONTENT_W,
    h: 0.36,
    fontFace: SANS,
    fontSize: 14,
    color: C.sand,
    align: "center",
    valign: "middle",
    margin: 0,
  });
  slide.addText(`${plural(count, "response")}  ·  exported ${exported}  ·  ${ADMIN_TIME_ZONE_LABEL}`, {
    x: MX,
    y: 5.2,
    w: CONTENT_W,
    h: 0.34,
    fontFace: SANS,
    fontSize: 12,
    color: C.muted,
    align: "center",
    valign: "middle",
    margin: 0,
  });
}

function addOverviewSlide(pptx: PptxGenJS, responses: StoredResponse[], now: Date) {
  const slide = pptx.addSlide({ masterName: MASTER });
  const top = slideHeading(slide, "Overview", "At a glance");

  // Headline numbers: one editable text box per tile.
  const summary = computeSummary(responses, now);
  const tiles: Array<[label: string, value: string, note: string]> = [
    ["Total responses", String(summary.total), summary.firstDay ? `since ${formatDayKey(summary.firstDay, true)}` : ""],
    ["Last 7 days", String(summary.last7Days), "today included"],
    ["Today", String(summary.today), "Pakistan time"],
    [
      "Median completion",
      formatDuration(summary.medianDurationSeconds),
      summary.timedCount > 0 ? `from ${plural(summary.timedCount, "timed response")}` : "no timed responses yet",
    ],
  ];
  const gap = 0.25;
  const tileW = (CONTENT_W - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([label, value, note], i) => {
    slide.addText(
      [
        {
          text: label.toUpperCase(),
          options: { fontFace: SANS, fontSize: 10, bold: true, color: C.muted, charSpacing: 1.5, breakLine: true },
        },
        { text: value, options: { fontFace: SERIF, fontSize: 36, color: C.sand, breakLine: true } },
        { text: note, options: { fontFace: SANS, fontSize: 10, color: C.muted } },
      ],
      {
        x: MX + i * (tileW + gap),
        y: top,
        w: tileW,
        h: 1.45,
        fill: { color: C.panel },
        line: { color: C.edge, width: 0.75 },
        valign: "middle",
        margin: [6, 14, 6, 14],
      },
    );
  });

  // Responses per day, from the first response to today (one week at least, two months at most).
  const chartTop = top + 1.75;
  kicker(slide, "Responses per day", MX, chartTop, CONTENT_W);
  const todayKey = dayKey(now);
  if (!summary.firstDay || !todayKey) {
    emptyNote(slide, "No responses yet.", chartTop + 0.45);
    return;
  }
  const spanDays =
    Math.round((Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${summary.firstDay}T00:00:00Z`)) / 86_400_000) + 1;
  const timeline = responsesPerDay(responses, now, Math.min(60, Math.max(7, spanDays)));

  slide.addChart(
    "bar",
    [
      {
        name: "Responses",
        labels: timeline.days.map((d) => formatDayKey(d.day)),
        values: timeline.days.map((d) => d.count),
      },
    ],
    {
      x: MX - 0.1,
      y: chartTop + 0.32,
      w: CONTENT_W + 0.2,
      h: FOOTER_Y - chartTop - 0.45,
      barDir: "col",
      barGapWidthPct: 40,
      chartColors: [C.gold],
      showLegend: false,
      showValue: true,
      // Positive numbers only: empty days carry no "0" label.
      dataLabelFormatCode: "0;;;",
      dataLabelPosition: "outEnd",
      dataLabelColor: C.sand,
      dataLabelFontFace: SANS,
      dataLabelFontSize: 10,
      catAxisLabelColor: C.muted,
      catAxisLabelFontFace: SANS,
      catAxisLabelFontSize: 9,
      catAxisLineShow: true,
      catAxisLineColor: C.line,
      valAxisHidden: true,
      valAxisMinVal: 0,
      valGridLine: { style: "none" },
      altText: `Responses per day, ${formatDayKey(timeline.days[0].day, true)} to ${formatDayKey(
        timeline.days[timeline.days.length - 1].day,
        true,
      )}: ${timeline.total} in total, peak ${timeline.peak ? `${timeline.peak.count} on ${formatDayKey(timeline.peak.day)}` : "none"}.`,
    },
  );
}

/** The most-picked option(s) of a question, ties joined. */
function topAnswer(stat: QuestionStat): { label: string; percent: string } {
  if (stat.answered === 0) return { label: "No answers yet", percent: "—" };
  const best = Math.max(...stat.options.map((o) => o.count));
  const leaders = stat.options.filter((o) => o.count === best);
  // Single choice: share of answers (as on its pie); multi: share of respondents (as on its bars).
  const percent =
    stat.kind === "multi" ? formatPercent(leaders[0].percent) : wholePercent(leaders[0].count, stat.selections);
  return { label: leaders.map((o) => o.label).join(" / "), percent };
}

function addTopAnswersSlide(pptx: PptxGenJS, all: SectionStats[]) {
  const slide = pptx.addSlide({ masterName: MASTER });
  const top = slideHeading(slide, "Highlights", "Top answers", "The answer chosen most often for every question.");

  const rows: PptxGenJS.TableRow[] = [
    [headerCell("Q", "right"), headerCell("Topic"), headerCell("Most chosen"), headerCell("%", "right")],
  ];
  for (const section of all) {
    for (const stat of section.questions) {
      const best = topAnswer(stat);
      rows.push([
        bodyCell(String(stat.number), { align: "right", color: C.goldLight, bold: true, size: 11 }),
        bodyCell(topic(stat), { size: 11, color: C.muted }),
        bodyCell(best.label, { size: 11 }),
        bodyCell(best.percent, { align: "right", bold: true, size: 11 }),
      ]);
    }
  }
  slide.addTable(rows, {
    x: MX,
    y: top,
    w: CONTENT_W,
    colW: [0.55, 4.6, 5.9, 1.08],
    rowH: 0.3,
    margin: [2, 6, 2, 6],
  });
  slide.addText("For “select all that apply” questions the % is of respondents; for single choice it is of answers.", {
    x: MX,
    y: FOOTER_Y - 0.36,
    w: CONTENT_W,
    h: 0.26,
    fontFace: SANS,
    fontSize: 9,
    italic: true,
    color: C.muted,
    margin: 0,
  });
}

function addSectionSlide(pptx: PptxGenJS, id: string, title: string) {
  const slide = pptx.addSlide({ masterName: MASTER });
  const inSection = questions.filter((q) => q.section === id);

  slide.addText(id, {
    x: MX,
    y: 1.2,
    w: 2.2,
    h: 2.2,
    fontFace: SERIF,
    fontSize: 150,
    color: C.goldLight,
    valign: "middle",
    margin: 0,
  });
  kicker(slide, `Section ${id}  ·  ${plural(inSection.length, "question")}`, MX + 2.4, 1.75, CONTENT_W - 2.4);
  slide.addText(title, {
    x: MX + 2.4,
    y: 2.08,
    w: CONTENT_W - 2.4,
    h: 1.1,
    fontFace: SERIF,
    fontSize: 40,
    color: C.sand,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
  goldRule(slide, 3.75);

  slide.addText(
    inSection.map((q, i) => ({
      text: `${q.number}.  ${q.prompt}`,
      options: { breakLine: i < inSection.length - 1 },
    })),
    {
      x: MX,
      y: 3.95,
      w: CONTENT_W,
      h: FOOTER_Y - 4.15,
      fontFace: SANS,
      fontSize: 15,
      color: C.muted,
      valign: "top",
      paraSpaceAfter: 6,
      margin: 0,
      fit: "shrink",
    },
  );
}

function addQuestionSlide(pptx: PptxGenJS, stat: QuestionStat, sectionTitle: string) {
  const slide = pptx.addSlide({ masterName: MASTER });
  const multi = stat.kind === "multi";

  kicker(slide, `Question ${stat.number}  ·  ${multi ? "Select all that apply" : "Single choice"}`, MX, 0.42, 7);
  slide.addText(`${stat.section}  ·  ${sectionTitle}`, {
    x: W - MX - 5,
    y: 0.42,
    w: 5,
    h: 0.3,
    fontFace: SANS,
    fontSize: 10,
    color: C.muted,
    align: "right",
    valign: "middle",
    margin: 0,
  });
  // The prompt box hugs its text (one or two lines), so the chart gets the rest of the slide.
  const promptH = Math.min(2, estimateLines(stat.prompt, 68)) * 0.46;
  const noteY = 0.78 + promptH + 0.1;
  const ruleY = noteY + 0.4;
  const top = ruleY + 0.18;
  slide.addText(stat.prompt, {
    x: MX,
    y: 0.78,
    w: CONTENT_W,
    h: promptH,
    fontFace: SERIF,
    fontSize: 26,
    color: C.sand,
    valign: "top",
    margin: 0,
    fit: "shrink",
  });
  const base = multi
    ? `${plural(stat.answered, "respondent")} answered  ·  ${plural(stat.selections, "selection")}  ·  bars show the share of respondents who chose each option, so they can add up to more than 100%`
    : `${plural(stat.answered, "respondent")} answered`;
  slide.addText(base, {
    x: MX,
    y: noteY,
    w: CONTENT_W,
    h: 0.3,
    fontFace: SANS,
    fontSize: 12,
    color: C.muted,
    valign: "middle",
    margin: 0,
  });
  goldRule(slide, ruleY);
  slide.addNotes(describeChart(stat));

  if (stat.answered === 0) {
    emptyNote(slide, "No answers yet.", top + 0.2);
    return;
  }

  if (multi) {
    addRankedBars(slide, stat, top);
  } else {
    addPieWithTable(slide, stat, top);
  }
}

/** Single choice: native pie (share of answers, % labels) beside a table with counts and matching swatches. */
function addPieWithTable(slide: Slide, stat: QuestionStat, top: number) {
  const colors = sliceColors(stat.options.length).map(hex);
  // Zero-count options stay in the table but not in the pie, where they would stack "0%" labels.
  const shown = stat.options.map((o, i) => ({ ...o, color: colors[i] })).filter((o) => o.count > 0);

  slide.addChart(
    "pie",
    [
      {
        name: "Share of answers",
        labels: shown.map((o) => o.label),
        values: shown.map((o) => o.count / stat.selections),
      },
    ],
    {
      x: MX - 0.15,
      y: top,
      w: 5.6,
      h: FOOTER_Y - top - 0.1,
      chartColors: shown.map((o) => o.color),
      firstSliceAng: 0,
      dataBorder: { pt: 1.5, color: C.night },
      showLegend: false,
      // The value is already the share; "show percentage" would re-round it its own way.
      showPercent: false,
      showValue: true,
      showLabel: false,
      showLeaderLines: true,
      dataLabelPosition: "outEnd",
      dataLabelFormatCode: "0%",
      dataLabelColor: C.sand,
      dataLabelFontFace: SANS,
      dataLabelFontSize: 14,
      dataLabelFontBold: true,
      altText: describeChart(stat),
    },
  );

  const rows: PptxGenJS.TableRow[] = [
    [
      { text: "", options: { fill: { color: C.panel }, border: cellBorder(C.gold, 1) } },
      headerCell("Option"),
      headerCell("Count", "right"),
      headerCell("%", "right"),
    ],
  ];
  stat.options.forEach((o, i) => {
    rows.push([
      {
        text: "",
        options: {
          fill: { color: colors[i] },
          // Thick night borders inset the colour so it reads as a swatch, not a stripe.
          border: { type: "solid", pt: 4, color: C.night },
        },
      },
      bodyCell(o.label),
      bodyCell(String(o.count), { align: "right", color: C.muted }),
      bodyCell(wholePercent(o.count, stat.selections), { align: "right", bold: true }),
    ]);
  });
  const tableX = 6.35;
  slide.addTable(rows, {
    x: tableX,
    y: top + 0.2,
    w: W - MX - tableX,
    colW: [0.32, 4.16, 0.95, 0.95],
    rowH: 0.44,
    margin: [3, 8, 3, 8],
  });
}

/** Select all that apply: native horizontal bars of % of respondents, largest first. */
function addRankedBars(slide: Slide, stat: QuestionStat, top: number) {
  // A bar chart draws its first category at the bottom: feed it smallest first so the largest is on top.
  const ranked = [...stat.options].sort((a, b) => a.percent - b.percent || b.label.localeCompare(a.label));
  const maxFraction = Math.max(...ranked.map((o) => o.percent / 100), 0.01);

  slide.addChart(
    "bar",
    [
      {
        name: "% of respondents",
        labels: ranked.map((o) => o.label),
        values: ranked.map((o) => o.count / stat.answered),
      },
    ],
    {
      x: MX - 0.1,
      y: top - 0.04,
      w: CONTENT_W + 0.2,
      h: FOOTER_Y - top - 0.1,
      barDir: "bar",
      barGapWidthPct: 45,
      chartColors: [C.gold],
      showLegend: false,
      showValue: true,
      dataLabelPosition: "outEnd",
      dataLabelFormatCode: "0%",
      dataLabelColor: C.sand,
      dataLabelFontFace: SANS,
      dataLabelFontSize: 13,
      dataLabelFontBold: true,
      catAxisLabelColor: C.sand,
      catAxisLabelFontFace: SANS,
      catAxisLabelFontSize: 13,
      catAxisLineShow: false,
      valAxisHidden: true,
      valAxisMinVal: 0,
      // Room on the right for the largest bar's label.
      valAxisMaxVal: Math.min(1, Math.ceil(maxFraction * 11) / 10),
      valGridLine: { style: "none" },
      altText: describeChart(stat),
    },
  );
}

/** Rough line count of a text box (no text measuring on the server). */
const estimateLines = (text: string, charsPerLine: number) =>
  text.split("\n").reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / charsPerLine)), 0);

function addSuggestionSlides(pptx: PptxGenJS, responses: StoredResponse[], sectionId: string) {
  for (const q of questions.filter((item) => item.kind === "text" && item.section === sectionId)) {
    const answers = textAnswers(responses, q.id);
    const eyebrow = `Question ${q.number}  ·  Open-ended`;
    const note = `${plural(answers.length, "suggestion")}  ·  ${q.prompt}`;

    if (answers.length === 0) {
      const slide = pptx.addSlide({ masterName: MASTER });
      const top = slideHeading(slide, eyebrow, "Suggestions", note);
      emptyNote(slide, "No suggestions yet.", top + 0.1);
      continue;
    }

    // Pack suggestions onto slides by estimated height; a very long one gets a slide to itself.
    // Inches: date line + spacing (~0.3"), then ~0.27" per 14pt line of ~128 characters.
    const BUDGET = 4.6;
    const height = (text: string) => 0.3 + estimateLines(text, 128) * 0.27;
    const pages: Array<typeof answers> = [];
    let page: typeof answers = [];
    let used = 0;
    for (const answer of answers) {
      const h = height(answer.text);
      if (page.length > 0 && used + h > BUDGET) {
        pages.push(page);
        page = [];
        used = 0;
      }
      page.push(answer);
      used += h;
    }
    if (page.length > 0) pages.push(page);

    let index = 0;
    pages.forEach((items, pageIndex) => {
      const slide = pptx.addSlide({ masterName: MASTER });
      const title = pages.length > 1 ? `Suggestions (${pageIndex + 1} of ${pages.length})` : "Suggestions";
      const top = slideHeading(slide, eyebrow, title, note);

      const runs: PptxGenJS.TextProps[] = [];
      items.forEach((answer, i) => {
        index += 1;
        const rtl = RTL_SCRIPT.test(answer.text);
        runs.push({
          text: `#${index}  ·  ${formatSortableDateTime(answer.createdAt)}`,
          options: {
            fontFace: SANS,
            fontSize: 10,
            bold: true,
            color: C.goldLight,
            charSpacing: 1,
            breakLine: true,
            paraSpaceAfter: 2,
          },
        });
        runs.push({
          text: answer.text,
          options: {
            fontFace: SANS,
            fontSize: 14,
            color: C.sand,
            breakLine: i < items.length - 1,
            paraSpaceAfter: 10,
            ...(rtl ? { rtlMode: true, align: "right" as const } : {}),
          },
        });
      });
      slide.addText(runs, {
        x: MX,
        y: top + 0.05,
        w: CONTENT_W,
        h: FOOTER_Y - top - 0.2,
        valign: "top",
        margin: 0,
        fit: "shrink",
      });
    });
  }
}

/* ---------- deck ---------- */

export async function buildResultsDeck(responses: StoredResponse[]): Promise<ArrayBuffer> {
  const now = new Date();
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Hudhud Saba";
  pptx.company = "Hudhud Saba";
  pptx.title = "Hudhud Saba — Survey Results";
  pptx.subject = site.tagline;
  defineMasters(pptx);

  const all = distributionsBySection(responses);

  addCoverSlide(pptx, responses.length, formatSortableDateTime(now.toISOString()));
  addOverviewSlide(pptx, responses, now);
  if (responses.length > 0) addTopAnswersSlide(pptx, all);

  for (const section of sections) {
    addSectionSlide(pptx, section.id, section.title);
    const stats = all.find((s) => s.id === section.id);
    for (const stat of stats?.questions ?? []) addQuestionSlide(pptx, stat, section.title);
    addSuggestionSlides(pptx, responses, section.id);
  }

  return (await pptx.write({ outputType: "arraybuffer" })) as ArrayBuffer;
}
