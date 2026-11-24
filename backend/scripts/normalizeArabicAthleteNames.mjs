import mongoose from "mongoose";
import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const SAMPLE_LIMIT = 5;
const BIN_WORDS = new Set(["بن", "ابن"]);
const APPLY_CHANGES = process.argv.includes("--apply");
const BACKUP_ARGUMENT = process.argv.find((argument) =>
  argument.startsWith("--backup="),
);
const BACKUP_PATH = BACKUP_ARGUMENT
  ? path.resolve(BACKUP_ARGUMENT.slice("--backup=".length))
  : null;

const splitArabicName = (value) => {
  const words = (value || "").trim().split(/\s+/).filter(Boolean);

  if (!/[\u0600-\u06FF]/.test(value || "")) {
    return { kind: "nonArabic", words };
  }

  if (words.length < 2) {
    return { kind: "notSplittable", words };
  }

  const binIndex = words.findIndex((word) => BIN_WORDS.has(word));
  if (binIndex === 2) {
    return {
      kind: "threeWordsBin",
      firstNameAr: words.slice(0, 2).join(" "),
      lastNameAr: words.slice(binIndex).join(" "),
    };
  }

  if (words.length === 3 && binIndex === -1) {
    return {
      kind: "threeWords",
      firstNameAr: words.slice(0, 2).join(" "),
      lastNameAr: words[2],
    };
  }

  if (words.length > 3 && binIndex !== -1) {
    return { kind: "otherMultiword", words };
  }

  return { kind: "otherMultiword", words };
};

const run = async () => {
  const mongoUri = process.env.URL_DB || process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MongoDB connection string is not configured");
  }

  await mongoose.connect(mongoUri);

  const counts = {
    totalAthletes: await mongoose.connection.db
      .collection("athletes")
      .countDocuments(),
    blankArabicLastName: 0,
    matchingRuleCandidates: 0,
    potentialThreeWords: 0,
    potentialThreeWordsBin: 0,
    potentialOtherMultiword: 0,
    potentialNotSplittable: 0,
    potentialNonArabic: 0,
    threeWords: 0,
    threeWordsBin: 0,
    otherMultiword: 0,
    notSplittable: 0,
    nonArabic: 0,
  };
  const samples = {
    threeWords: [],
    threeWordsBin: [],
    otherMultiword: [],
    notSplittable: [],
    nonArabic: [],
  };
  const candidates = [];
  const cursor = mongoose.connection.db.collection("athletes").find(
    {
      $or: [
        { lastNameAr: { $exists: false } },
        { lastNameAr: null },
        { lastNameAr: /^\s*$/ },
      ],
    },
    {
      projection: {
        _id: 1,
        firstNameAr: 1,
        lastNameAr: 1,
        updatedAt: 1,
      },
    },
  );

  for await (const athlete of cursor) {
    counts.blankArabicLastName += 1;
    const split = splitArabicName(athlete.firstNameAr);
    counts[`potential${split.kind[0].toUpperCase()}${split.kind.slice(1)}`] += 1;

    if (split.firstNameAr && split.lastNameAr) {
      counts.matchingRuleCandidates += 1;
      counts[split.kind] += 1;
      const candidate = {
        athleteId: athlete._id.toString(),
        _id: athlete._id,
        updatedAt: athlete.updatedAt,
        currentFirstNameAr: athlete.firstNameAr || "",
        currentLastNameAr: athlete.lastNameAr ?? null,
        proposedFirstNameAr: split.firstNameAr || "",
        proposedLastNameAr: split.lastNameAr || "",
      };
      candidates.push(candidate);

      if (samples[split.kind] && samples[split.kind].length < SAMPLE_LIMIT) {
        const { _id, ...sample } = candidate;
        samples[split.kind].push(sample);
      }
    }
  }

  let updateSummary = null;
  if (APPLY_CHANGES) {
    if (!BACKUP_PATH) {
      throw new Error(
        "Applying changes requires a local backup path via --backup=<path>",
      );
    }

    const backupRecords = candidates.map(
      ({
        _id,
        athleteId,
        currentFirstNameAr,
        currentLastNameAr,
        proposedFirstNameAr,
        proposedLastNameAr,
        updatedAt,
      }) => ({
        athleteId,
        firstNameAr: currentFirstNameAr,
        lastNameAr: currentLastNameAr,
        proposedFirstNameAr,
        proposedLastNameAr,
        updatedAt: updatedAt || null,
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
    const athletesCollection = mongoose.connection.db.collection("athletes");

    for (const candidate of candidates) {
      const filter = {
        _id: candidate._id,
        firstNameAr: candidate.currentFirstNameAr,
        $or: [
          { lastNameAr: { $exists: false } },
          { lastNameAr: null },
          { lastNameAr: /^\s*$/ },
        ],
      };
      if (candidate.updatedAt) {
        filter.updatedAt = candidate.updatedAt;
      } else {
        filter.updatedAt = { $exists: false };
      }

      const result = await athletesCollection.updateOne(filter, {
        $set: {
          firstNameAr: candidate.proposedFirstNameAr,
          lastNameAr: candidate.proposedLastNameAr,
          updatedAt: new Date(),
        },
      });

      if (result.modifiedCount === 1) {
        updated += 1;
      } else {
        skippedConcurrentChanges += 1;
      }
    }

    updateSummary = {
      matchedCandidates: candidates.length,
      updated,
      skippedConcurrentChanges,
      backupPath: BACKUP_PATH,
    };
  }

  console.log(
    JSON.stringify(
      {
        mode: APPLY_CHANGES ? "apply" : "dry-run; no database records were modified",
        rule: "blank Arabic last name and Arabic first name matching exactly three words, or two given-name words followed by بن/ابن and surname",
        counts,
        samples,
        updateSummary,
      },
      null,
      2,
    ),
  );
};

run()
  .catch((error) => {
    console.error("Arabic-name normalization failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
