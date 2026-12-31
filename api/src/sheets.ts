import {
  buildSheetRowValues,
  compareEntriesChronologically,
  findChronologicalInsertIndex,
  isoDateToDisplay,
  parseSheetRow,
} from "./formatting";
import type {
  AddEntryResult,
  DrinkEntry,
  NewEntryInput,
  YearSheetInfo,
} from "./types";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const YEAR_SHEET_RE = /^(\d{4})-sheet$/;
const DATA_START_ROW = 6;

async function sheetsFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${SHEETS_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Google Sheets API error (${response.status}): ${errBody}`);
  }
  return (await response.json()) as T;
}

export async function listYearSheets(
  accessToken: string,
  spreadsheetId: string,
): Promise<YearSheetInfo[]> {
  const data = await sheetsFetch<{
    sheets?: Array<{
      properties?: { sheetId?: number; title?: string; index?: number };
    }>;
  }>(
    accessToken,
    `/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title,index)`,
  );

  const result: YearSheetInfo[] = [];
  for (const s of data.sheets ?? []) {
    const title = s.properties?.title ?? "";
    const match = title.match(YEAR_SHEET_RE);
    if (match && s.properties?.sheetId !== undefined) {
      result.push({
        year: Number(match[1]),
        title,
        sheetId: s.properties.sheetId,
        index: s.properties.index ?? 0,
      });
    }
  }
  return result.sort((a, b) => a.year - b.year);
}

export async function readAllEntries(
  accessToken: string,
  spreadsheetId: string,
  yearFilter?: number,
): Promise<{ years: number[]; entries: DrinkEntry[] }> {
  const yearSheets = await listYearSheets(accessToken, spreadsheetId);
  const years = yearSheets.map((s) => s.year);

  const targetSheets = yearFilter
    ? yearSheets.filter((s) => s.year === yearFilter)
    : yearSheets;

  if (targetSheets.length === 0) {
    return { years, entries: [] };
  }

  const params = new URLSearchParams();
  for (const sheet of targetSheets) {
    params.append("ranges", `'${sheet.title}'!B${DATA_START_ROW}:K3000`);
  }
  params.set("valueRenderOption", "UNFORMATTED_VALUE");

  const data = await sheetsFetch<{
    valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
  }>(
    accessToken,
    `/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
  );

  const entries: DrinkEntry[] = [];
  const ranges = data.valueRanges ?? [];

  for (let i = 0; i < targetSheets.length; i++) {
    const sheet = targetSheets[i];
    const rows = ranges[i]?.values ?? [];
    for (let r = 0; r < rows.length; r++) {
      const parsed = parseSheetRow(
        rows[r],
        sheet.title,
        DATA_START_ROW + r,
        sheet.year,
      );
      if (parsed) {
        entries.push(parsed);
      }
    }
  }

  entries.sort(compareEntriesChronologically);
  return { years, entries };
}

export async function ensureYearSheet(
  accessToken: string,
  spreadsheetId: string,
  year: number,
  existingSheets: YearSheetInfo[],
): Promise<YearSheetInfo> {
  const found = existingSheets.find((s) => s.year === year);
  if (found) return found;

  const title = `${year}-sheet`;
  const templateSheet = existingSheets[existingSheets.length - 1];
  const insertIndex = templateSheet ? templateSheet.index + 1 : 0;

  const addRes = await sheetsFetch<{
    replies?: Array<{
      addSheet?: { properties?: { sheetId?: number; title?: string; index?: number } };
    }>;
  }>(accessToken, `/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      requests: [
        {
          addSheet: {
            properties: {
              title,
              index: insertIndex,
              gridProperties: { rowCount: 1000, columnCount: 20 },
            },
          },
        },
      ],
    }),
  });

  const newSheetId = addRes.replies?.[0]?.addSheet?.properties?.sheetId;
  if (newSheetId === undefined) {
    throw new Error(`Failed to create sheet ${title}`);
  }

  if (templateSheet) {
    await sheetsFetch(
      accessToken,
      `/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              copyPaste: {
                source: {
                  sheetId: templateSheet.sheetId,
                  startRowIndex: 0,
                  endRowIndex: 5,
                  startColumnIndex: 0,
                  endColumnIndex: 14,
                },
                destination: {
                  sheetId: newSheetId,
                  startRowIndex: 0,
                  endRowIndex: 5,
                  startColumnIndex: 0,
                  endColumnIndex: 14,
                },
                pasteType: "PASTE_NORMAL",
              },
            },
            {
              copyPaste: {
                source: {
                  sheetId: templateSheet.sheetId,
                  startRowIndex: 4,
                  endRowIndex: 8,
                  startColumnIndex: 12,
                  endColumnIndex: 14,
                },
                destination: {
                  sheetId: newSheetId,
                  startRowIndex: 4,
                  endRowIndex: 8,
                  startColumnIndex: 12,
                  endColumnIndex: 14,
                },
                pasteType: "PASTE_NORMAL",
              },
            },
            {
              copyPaste: {
                source: {
                  sheetId: templateSheet.sheetId,
                  startRowIndex: 5,
                  endRowIndex: 6,
                  startColumnIndex: 1,
                  endColumnIndex: 11,
                },
                destination: {
                  sheetId: newSheetId,
                  startRowIndex: 5,
                  endRowIndex: 6,
                  startColumnIndex: 1,
                  endColumnIndex: 11,
                },
                pasteType: "PASTE_FORMAT",
              },
            },
            {
              copyPaste: {
                source: {
                  sheetId: templateSheet.sheetId,
                  startRowIndex: 6,
                  endRowIndex: 7,
                  startColumnIndex: 1,
                  endColumnIndex: 11,
                },
                destination: {
                  sheetId: newSheetId,
                  startRowIndex: 6,
                  endRowIndex: 500,
                  startColumnIndex: 1,
                  endColumnIndex: 11,
                },
                pasteType: "PASTE_FORMAT",
              },
            },
          ],
        }),
      },
    );
  }

  return {
    year,
    title,
    sheetId: newSheetId,
    index: insertIndex,
  };
}

async function copyRowFormatIfNeeded(
  accessToken: string,
  spreadsheetId: string,
  sheetId: number,
  targetRowNumber: number,
): Promise<void> {
  // Rows 6..500 are pre-formatted on new year tabs; beyond that (or on 2026-sheet past existing rows),
  // copy formatting from the previous data row so borders and custom unit formats stay crisp.
  if (targetRowNumber <= DATA_START_ROW) return;
  const sourceRowIndex = targetRowNumber - 2; // 0-indexed previous row
  const destRowIndex = targetRowNumber - 1;   // 0-indexed target row

  await sheetsFetch(
    accessToken,
    `/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            copyPaste: {
              source: {
                sheetId,
                startRowIndex: sourceRowIndex,
                endRowIndex: sourceRowIndex + 1,
                startColumnIndex: 1,
                endColumnIndex: 11,
              },
              destination: {
                sheetId,
                startRowIndex: destRowIndex,
                endRowIndex: destRowIndex + 1,
                startColumnIndex: 1,
                endColumnIndex: 11,
              },
              pasteType: "PASTE_FORMAT",
            },
          },
        ],
      }),
    },
  );
}

/**
 * Inserts a new drink entry into the appropriate `YYYY-sheet`, keeping columns B:K
 * strictly sorted by Date+Time while NEVER shifting the M:N Combined summary table.
 */
export async function insertEntrySorted(
  accessToken: string,
  spreadsheetId: string,
  input: NewEntryInput,
): Promise<AddEntryResult> {
  const year = Number(input.date.slice(0, 4));
  const existingSheets = await listYearSheets(accessToken, spreadsheetId);
  const sheet = await ensureYearSheet(accessToken, spreadsheetId, year, existingSheets);

  const rangeRes = await sheetsFetch<{ values?: unknown[][] }>(
    accessToken,
    `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${sheet.title}'!B${DATA_START_ROW}:K3000`)}?valueRenderOption=UNFORMATTED_VALUE`,
  );

  const existingEntries: DrinkEntry[] = [];
  const rawRows = rangeRes.values ?? [];
  for (let i = 0; i < rawRows.length; i++) {
    const parsed = parseSheetRow(
      rawRows[i],
      sheet.title,
      DATA_START_ROW + i,
      year,
    );
    if (parsed) {
      existingEntries.push(parsed);
    }
  }

  // Ensure existing list is sorted before finding the insertion point
  existingEntries.sort(compareEntriesChronologically);

  const dateDisplay = isoDateToDisplay(input.date);
  const sortKey = `${input.date}T${input.time}`;
  const insertIdx = findChronologicalInsertIndex(existingEntries, sortKey);
  const insertedRowNumber = DATA_START_ROW + insertIdx;
  const insertedAtEnd = insertIdx === existingEntries.length;

  const newEntry: DrinkEntry = {
    id: `${sheet.title}:${insertedRowNumber}`,
    sheet: sheet.title,
    row: insertedRowNumber,
    year,
    date: input.date,
    dateDisplay,
    time: input.time,
    sortKey,
    brand: input.brand,
    flavour: input.flavour,
    sugar: input.sugar,
    caffeine: input.caffeine,
    volume: input.volume,
    category: input.category,
    note: input.note ?? "",
  };

  if (insertedAtEnd) {
    const rowValues = buildSheetRowValues(newEntry, insertedRowNumber);
    const writeRange = `'${sheet.title}'!B${insertedRowNumber}:K${insertedRowNumber}`;

    await sheetsFetch(
      accessToken,
      `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({
          range: writeRange,
          majorDimension: "ROWS",
          values: [rowValues],
        }),
      },
    );

    await copyRowFormatIfNeeded(
      accessToken,
      spreadsheetId,
      sheet.sheetId,
      insertedRowNumber,
    );
  } else {
    // Chronological insertion: splice into sorted array and rewrite ONLY B<insertRow>:K<newLastRow>
    const combined = [
      ...existingEntries.slice(0, insertIdx),
      newEntry,
      ...existingEntries.slice(insertIdx),
    ];

    const startRow = insertedRowNumber;
    const endRow = DATA_START_ROW + combined.length - 1;
    const sliceValues = combined
      .slice(insertIdx)
      .map((item, offset) => buildSheetRowValues(item, startRow + offset));

    const writeRange = `'${sheet.title}'!B${startRow}:K${endRow}`;

    await sheetsFetch(
      accessToken,
      `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({
          range: writeRange,
          majorDimension: "ROWS",
          values: sliceValues,
        }),
      },
    );

    await copyRowFormatIfNeeded(accessToken, spreadsheetId, sheet.sheetId, endRow);
  }

  return {
    ok: true,
    sheet: sheet.title,
    row: insertedRowNumber,
    insertedAtEnd,
    entry: newEntry,
  };
}
