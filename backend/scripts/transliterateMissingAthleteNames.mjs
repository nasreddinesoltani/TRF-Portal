import mongoose from "mongoose";
import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const SAMPLE_LIMIT = 12;
const APPLY_CHANGES = process.argv.includes("--apply");
const BACKUP_ARGUMENT = process.argv.find((argument) =>
  argument.startsWith("--backup="),
);
const BACKUP_PATH = BACKUP_ARGUMENT
  ? path.resolve(BACKUP_ARGUMENT.slice("--backup=".length))
  : null;

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
const NORMALIZED_LETTERS = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ؤ: "و",
  ئ: "ي",
  ى: "ي",
};

const COMMON_NAME_TRANSLITERATIONS = new Map([
  ["طلال", "Talal"],
  ["هنانة", "Hanana"],
  ["إبراهيم", "Ibrahim"],
  ["ابراهيم", "Ibrahim"],
  ["بوعصيدة", "Bouassida"],
  ["ناريمان", "Nariman"],
  ["بن", "Ben"],
  ["ابن", "Ibn"],
  ["مسعود", "Massoud"],
  ["نصرالدين", "Nasreddine"],
  ["نصر الدين", "Nasreddine"],
  ["سلطاني", "Soltani"],
  ["محمد", "Mohamed"],
  ["محمود", "Mahmoud"],
  ["أحمد", "Ahmed"],
  ["احمد", "Ahmed"],
  ["علي", "Ali"],
  ["حسن", "Hassan"],
  ["حسين", "Hussein"],
  ["زهرة", "Zahra"],
  ["حياة", "Hayet"],
  ["سلمى", "Salma"],
  ["إيمان", "Imen"],
  ["ايمان", "Imen"],
  ["المنذر", "Elmonther"],
  ["الجيلاني", "El Jilani"],
  ["جلال", "Jalal"],
  ["المملوك", "El Mamlouk"],
  ["راينر", "Rainer"],
  ["بول", "Boul"],
  ["كريشال", "Krishal"],
  ["سوسن", "Soussen"],
  ["الشايب", "Echaieb"],
  ["الكنزاري", "El Kenzari"],
  ["طارق", "Tarek"],
  ["كشيدة", "Kachida"],
  ["باديس", "Badis"],
  ["بوزيدي", "Bouzidi"],
  ["عزة", "Azza"],
  ["بدره", "Badra"],
  ["سورين", "Soren"],
  ["فيجو", "Vigo"],
  ["شتين", "Stein"],
  ["العيدودي", "Elaidoudi"],
  ["المثلوثي", "Methlouthi"],
]);

const LETTER_TRANSLITERATIONS = {
  ا: "a",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "j",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "dh",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "ch",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "dh",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  و: "ou",
  ي: "i",
  ة: "a",
  ء: "",
};

const normalizeArabic = (value) =>
  value
    .normalize("NFC")
    .replace(ARABIC_DIACRITICS, "")
    .replace(/[أإآٱؤئىي]/g, (letter) => NORMALIZED_LETTERS[letter] || letter)
    .trim();

const titleCase = (value) =>
  value
    .split(/(\s+|-)/)
    .map((part) => {
      if (!part || /^\s+$/.test(part) || part === "-") {
        return part;
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join("");

const transliterateWord = (word) => {
  const normalized = normalizeArabic(word);
  const commonName = COMMON_NAME_TRANSLITERATIONS.get(normalized);
  if (commonName) {
    return commonName;
  }

  const characters = [...normalized];
  let transliterated = characters
    .map((character) => LETTER_TRANSLITERATIONS[character] ?? character)
    .join("");

  if (/^بو/.test(normalized)) {
    transliterated = `Bou${characters
      .slice(2)
      .map((character) => LETTER_TRANSLITERATIONS[character] ?? character)
      .join("")}`;
  } else if (normalized.startsWith("ال")) {
    transliterated = `El${characters
      .slice(2)
      .map((character) => LETTER_TRANSLITERATIONS[character] ?? character)
      .join("")}`;
  }

  if (/^[bcdfghjklmnpqrstvwxyz]{2}/i.test(transliterated)) {
    transliterated = transliterated.replace(
      /^([bcdfghjklmnpqrstvwxyz])([bcdfghjklmnpqrstvwxyz])/i,
      "$1a$2",
    );
  }

  return titleCase(transliterated);
};

const transliterateName = (value) => {
  const normalized = (value || "").trim();
  if (!normalized || !ARABIC_SCRIPT.test(normalized)) {
    return null;
  }

  return normalized
    .split(/\s+/)
    .map(transliterateWord)
    .filter(Boolean)
    .join(" ");
};

const isBlank = (value) => !value || !value.trim();

const addSnapshotCondition = (filter, field, value) => {
  if (value === undefined) {
    filter.$and.push({ [field]: { $exists: false } });
  } else {
    filter.$and.push({ [field]: value });
    if (value === null) {
      filter.$and.push({ [field]: { $exists: true } });
    }
  }
};

const run = async () => {
  const mongoUri = process.env.URL_DB || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MongoDB connection string is not configured");
  }

  await mongoose.connect(mongoUri);
  const athletesCollection = mongoose.connection.db.collection("athletes");
  const counts = {
    totalAthletes: await athletesCollection.countDocuments(),
    missingLatinFirstName: 0,
    missingLatinLastName: 0,
    bothLatinNamesMissing: 0,
    firstNameCandidates: 0,
    lastNameCandidates: 0,
    skippedWithoutArabicSource: 0,
    skippedNonArabicSource: 0,
  };
  const samples = [];
  const candidates = [];
  const cursor = athletesCollection.find(
    {
      $or: [
        { firstName: { $exists: false } },
        { firstName: null },
        { firstName: /^\s*$/ },
        { lastName: { $exists: false } },
        { lastName: null },
        { lastName: /^\s*$/ },
      ],
    },
    {
      projection: {
        _id: 1,
        firstName: 1,
        lastName: 1,
        firstNameAr: 1,
        lastNameAr: 1,
        updatedAt: 1,
      },
    },
  );

  for await (const athlete of cursor) {
    const firstNameMissing = isBlank(athlete.firstName);
    const lastNameMissing = isBlank(athlete.lastName);

    if (firstNameMissing) counts.missingLatinFirstName += 1;
    if (lastNameMissing) counts.missingLatinLastName += 1;
    if (firstNameMissing && lastNameMissing) counts.bothLatinNamesMissing += 1;

    const candidate = {
      _id: athlete._id,
      athleteId: athlete._id.toString(),
      firstName: athlete.firstName,
      lastName: athlete.lastName,
      firstNameAr: athlete.firstNameAr,
      lastNameAr: athlete.lastNameAr,
      updatedAt: athlete.updatedAt,
      proposedFirstName: null,
      proposedLastName: null,
    };

    if (firstNameMissing) {
      const transliterated = transliterateName(athlete.firstNameAr);
      if (transliterated) {
        candidate.proposedFirstName = transliterated;
        counts.firstNameCandidates += 1;
      } else if (!athlete.firstNameAr?.trim()) {
        counts.skippedWithoutArabicSource += 1;
      } else {
        counts.skippedNonArabicSource += 1;
      }
    }

    if (lastNameMissing) {
      const transliterated = transliterateName(athlete.lastNameAr);
      if (transliterated) {
        candidate.proposedLastName = transliterated;
        counts.lastNameCandidates += 1;
      } else if (!athlete.lastNameAr?.trim()) {
        counts.skippedWithoutArabicSource += 1;
      } else {
        counts.skippedNonArabicSource += 1;
      }
    }

    if (candidate.proposedFirstName || candidate.proposedLastName) {
      candidates.push(candidate);
      if (samples.length < SAMPLE_LIMIT) {
        const { _id, ...sample } = candidate;
        samples.push({
          ...sample,
          firstName: sample.firstName || "",
          lastName: sample.lastName || "",
        });
      }
    }
  }

  let updateSummary = null;
  if (APPLY_CHANGES) {
    if (!BACKUP_PATH) {
      throw new Error(
        "Applying changes requires a backup path via --backup=<path>",
      );
    }

    const backupRecords = candidates.map(
      ({
        athleteId,
        firstName,
        lastName,
        firstNameAr,
        lastNameAr,
        proposedFirstName,
        proposedLastName,
        updatedAt,
      }) => ({
        athleteId,
        firstName,
        lastName,
        firstNameAr: firstNameAr ?? null,
        lastNameAr: lastNameAr ?? null,
        proposedFirstName,
        proposedLastName,
        updatedAt,
      }),
    );

    await fs.mkdir(path.dirname(BACKUP_PATH), { recursive: true });
    await fs.writeFile(
      BACKUP_PATH,
      `${JSON.stringify(backupRecords, null, 2)}\n`,
      { flag: "wx" },
    );

    let updated = 0;
    let skippedConcurrentChanges = 0;

    for (const candidate of candidates) {
      const filter = {
        _id: candidate._id,
        $and: [],
      };
      addSnapshotCondition(filter, "firstNameAr", candidate.firstNameAr);
      addSnapshotCondition(filter, "lastNameAr", candidate.lastNameAr);
      addSnapshotCondition(filter, "updatedAt", candidate.updatedAt);

      if (candidate.proposedFirstName) {
        filter.$and.push({
          $or: [
            { firstName: { $exists: false } },
            { firstName: null },
            { firstName: /^\s*$/ },
          ],
        });
      }
      if (candidate.proposedLastName) {
        filter.$and.push({
          $or: [
            { lastName: { $exists: false } },
            { lastName: null },
            { lastName: /^\s*$/ },
          ],
        });
      }
      const fieldsToSet = { updatedAt: new Date() };
      if (candidate.proposedFirstName) {
        fieldsToSet.firstName = candidate.proposedFirstName;
      }
      if (candidate.proposedLastName) {
        fieldsToSet.lastName = candidate.proposedLastName;
      }

      const result = await athletesCollection.updateOne(filter, {
        $set: fieldsToSet,
      });

      if (result.modifiedCount === 1) {
        updated += 1;
      } else {
        skippedConcurrentChanges += 1;
      }
    }

    updateSummary = {
      candidateAthletes: candidates.length,
      updated,
      skippedConcurrentChanges,
      backupPath: BACKUP_PATH,
    };
  }

  console.log(
    JSON.stringify(
      {
        mode: APPLY_CHANGES
          ? "apply"
          : "dry-run; no database records were modified",
        rule: "transliterate Arabic first/last name only into corresponding blank Latin field; preserve existing Latin names",
        counts,
        candidateAthletes: candidates.length,
        samples,
        updateSummary,
        note: "Transliterations are suggestions and may need correction to match official documents.",
      },
      null,
      2,
    ),
  );
};

run()
  .catch((error) => {
    console.error("Athlete-name transliteration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
