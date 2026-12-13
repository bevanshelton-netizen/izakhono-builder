import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const productRoot = resolve(here, "..");
const manifestPath = join(productRoot, "data", "za-regulatory-register-source-manifest-2026-12.json");

const REGISTRATION_NUMBER = /\b\d{4}\s*\/\s*(?:HE|S?FE)\s*\d{2}\s*\/\s*\d{3,4}[A-Z]?\b/i;
const PROVINCES = [
  "Eastern Cape", "Free State", "Gauteng", "KwaZulu-Natal",
  "Limpopo", "Mpumalanga", "Northern Cape", "North West", "Western Cape"
];

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function cleanLine(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\*\*/g, "")
    .replace(/\*/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSectionInfo(text, startPattern, endPattern = null) {
  const start = startPattern.exec(text);
  if (!start) throw new Error("REGISTER_SECTION_START_NOT_FOUND:" + startPattern);
  const contentStart = start.index + start[0].length;
  const remaining = text.slice(contentStart);
  const end = endPattern ? endPattern.exec(remaining) : null;
  if (endPattern && !end) throw new Error("REGISTER_SECTION_END_NOT_FOUND:" + endPattern);
  return {
    text: end ? remaining.slice(0, end.index) : remaining,
    pageOffset: text.slice(0, start.index + start[0].length).split("\f").length - 1
  };
}

export function parseNumberedRows(sectionText, options = {}) {
  const {
    sourceId,
    sourceUrl,
    sourceUpdatedAt,
    sourceType,
    registrationStatus,
    expectedCount = null,
    pageOffset = 0,
    requireRegistrationNumber = false
  } = options;
  const lines = sectionText.split(/\r?\n/);
  const starts = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^\s*(\d{1,3})\.\s*(.*)$/);
    if (match) starts.push({ index, number: Number(match[1]), firstLine: match[2] || "" });
  }
  const rows = starts.map((start, position) => {
    const end = starts[position + 1]?.index ?? lines.length;
    const rawLines = lines.slice(start.index, end);
    const rawText = rawLines.join("\n");
    const nameCandidates = [start.firstLine, ...rawLines.slice(1)]
      .map(line => cleanLine(line).replace(REGISTRATION_NUMBER, "").trim())
      .filter(Boolean)
      .filter(line => !/^(CONTACT PERSON|CONTACT PERSONS|CONTACT DETAILS|CONTACT INFORMATION|CONTACT|WEBSITE|EMAIL|EMAIL ADDRESS|TEL|TELEPHONE|FAX|CELL|MOBILE|PO BOX|PRIVATE BAG)\b/i.test(line))
      .filter(line => !/^\d{1,3}\.$/.test(line));
    const candidateName = nameCandidates[0] || null;
    const normalizedText = rawText.replace(/\s+/g, " ");
    const registrationNumber = normalizedText.match(REGISTRATION_NUMBER)?.[0]?.replace(/\s+/g, "").toUpperCase() || null;
    const provinceCandidate = PROVINCES.find(province =>
      new RegExp("\\b" + province + "\\b", "i").test(rawText)
    ) || null;
    const localPage = sectionText.slice(0, lines.slice(0, start.index).join("\n").length).split("\f").length;
    return {
      source_id: sourceId,
      source_url: sourceUrl,
      source_updated_at: sourceUpdatedAt,
      source_type: sourceType,
      registration_status: registrationStatus,
      source_row_number: start.number,
      source_page_candidate: pageOffset + localPage,
      institution_name_candidate: candidateName,
      registration_number: registrationNumber,
      province_candidate: provinceCandidate,
      source_record_sha256: sha256(rawText),
      review_status: "needs-review",
      discoverable: false,
      programme_accreditation_status: "not_assessed",
      curriculum_verification_status: "not_assessed"
    };
  });
  const sequential = rows.every((row, index) => row.source_row_number === index + 1);
  const countMatches = expectedCount == null || rows.length === expectedCount;
  return {
    rows,
    checks: {
      expected_count: expectedCount,
      actual_count: rows.length,
      count_matches: countMatches,
      numbering_sequential_from_one: sequential,
      all_rows_have_candidate_names: rows.every(row => Boolean(row.institution_name_candidate)),
      all_rows_have_registration_numbers: rows.every(row => Boolean(row.registration_number)),
      missing_registration_number_examples: rows.filter(row => !row.registration_number).slice(0, 5).map(row => ({ row: row.source_row_number, name: row.institution_name_candidate, page: row.source_page_candidate })),
      registration_numbers_required: requireRegistrationNumber
    }
  };
}

async function download(url, destination) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120000), redirect: "follow" });
  if (!response.ok) throw new Error("REGISTER_DOWNLOAD_FAILED:" + response.status + ":" + url);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1000) throw new Error("REGISTER_DOWNLOAD_TOO_SMALL:" + url);
  await writeFile(destination, bytes);
  return { sha256: sha256(bytes) };
}

function pdfText(path) {
  return execFileSync("pdftotext", ["-layout", path, "-"], {
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024
  });
}

export async function stageRegisters({ outputDir = join(productRoot, "data", "staging") } = {}) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const tempDir = await mkdtemp(join(tmpdir(), "global-campus-dhet-"));
  await mkdir(outputDir, { recursive: true });
  try {
    const phei = manifest.sources.find(source => source.source_id === "za-dhet-private-higher-education-register-2026-12-02");
    const fet = manifest.sources.find(source => source.source_id === "za-dhet-private-colleges-register-2026-05-19");
    const pheiPath = join(tempDir, basename(new URL(phei.url).pathname));
    const fetPath = join(tempDir, basename(new URL(fet.url).pathname));
    const [pheiDownload, fetDownload] = await Promise.all([
      download(phei.url, pheiPath),
      download(fet.url, fetPath)
    ]);
    const pheiText = pdfText(pheiPath);
    const fetText = pdfText(fetPath);

    const pheiRegisteredSection = extractSectionInfo(
      pheiText,
      /^\s*1\.\s*REGISTERED INSTITUTIONS\s*$/im,
      /^\s*2\.\s*PROVISIONALLY REGISTERED INSTITUTIONS\s*$/im
    );
    const pheiProvisionalSection = extractSectionInfo(
      pheiText,
      /^\s*2\.\s*PROVISIONALLY REGISTERED INSTITUTIONS\s*$/im,
      /^\s*3\.\s*THE REGISTRATION OF THE FOLLOWING INSTITUTIONS ARE CANCELLED/im
    );
    const fetCancelledSection = extractSectionInfo(
      fetText,
      /^\s*SECTION A\s*:/im,
      /^\s*SECTION B\s*:\s*REGISTERED PRIVATE COLLEGES/im
    );
    const fetRegisteredSection = extractSectionInfo(
      fetText,
      /^\s*SECTION B\s*:\s*REGISTERED PRIVATE COLLEGES/im
    );

    const pheiRegistered = parseNumberedRows(pheiRegisteredSection.text, {
      sourceId: phei.source_id, sourceUrl: phei.url, sourceUpdatedAt: phei.updated_at,
      sourceType: "private-higher-education", registrationStatus: "registered",
      expectedCount: 85, pageOffset: pheiRegisteredSection.pageOffset, requireRegistrationNumber: true
    });
    const pheiProvisional = parseNumberedRows(pheiProvisionalSection.text, {
      sourceId: phei.source_id, sourceUrl: phei.url, sourceUpdatedAt: phei.updated_at,
      sourceType: "private-higher-education", registrationStatus: "provisionally_registered",
      expectedCount: 58, pageOffset: pheiProvisionalSection.pageOffset, requireRegistrationNumber: true
    });
    const fetCancelled = parseNumberedRows(fetCancelledSection.text, {
      sourceId: fet.source_id, sourceUrl: fet.url, sourceUpdatedAt: fet.updated_at,
      sourceType: "private-college-ncv-aet", registrationStatus: "cancelled",
      expectedCount: 80, pageOffset: fetCancelledSection.pageOffset
    });
    const fetRegistered = parseNumberedRows(fetRegisteredSection.text, {
      sourceId: fet.source_id, sourceUrl: fet.url, sourceUpdatedAt: fet.updated_at,
      sourceType: "private-college-ncv-aet", registrationStatus: "registered",
      expectedCount: 56, pageOffset: fetRegisteredSection.pageOffset
    });

    const groups = [
      { name: "phei_registered", ...pheiRegistered },
      { name: "phei_provisionally_registered", ...pheiProvisional },
      { name: "private_colleges_cancelled", ...fetCancelled },
      { name: "private_colleges_registered", ...fetRegistered }
    ];
    const checksPassed = groups.every(group =>
      group.checks.count_matches &&
      group.checks.numbering_sequential_from_one &&
      group.checks.all_rows_have_candidate_names &&
      (!group.checks.registration_numbers_required || group.checks.all_rows_have_registration_numbers)
    );
    const output = {
      dataset_id: "za-dhet-register-staging",
      captured_at: new Date().toISOString(),
      status: checksPassed ? "staged-needs-human-review" : "staged-count-or-parse-check-failed",
      discoverable: false,
      source_files: [
        { source_id: phei.source_id, url: phei.url, sha256: pheiDownload.sha256 },
        { source_id: fet.source_id, url: fet.url, sha256: fetDownload.sha256 }
      ],
      groups: groups.map(group => ({
        name: group.name,
        count: group.rows.length,
        checks: group.checks,
        rows: group.rows
      })),
      publication_policy: "Staging only. No row is verified or student-discoverable. Human review must compare each candidate with the official register and confirm programme and site scope."
    };
    const date = new Date().toISOString().slice(0, 10);
    const outputPath = join(outputDir, "za-dhet-register-staging-" + date + ".json");
    await writeFile(outputPath, JSON.stringify(output, null, 2) + "\n");
    return {
      outputPath,
      checksPassed,
      counts: groups.map(group => ({ name: group.name, count: group.rows.length, checks: group.checks }))
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const outputArg = process.argv.indexOf("--output-dir");
  const outputDir = outputArg >= 0 ? resolve(process.argv[outputArg + 1]) : undefined;
  stageRegisters({ outputDir })
    .then(result => {
      console.log(JSON.stringify(result, null, 2));
      if (!result.checksPassed) process.exitCode = 1;
    })
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
