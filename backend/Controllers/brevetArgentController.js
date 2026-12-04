import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import ExcelJS from "exceljs";
import Athlete from "../Models/athleteModel.js";
import BrevetArgentRegistration from "../Models/brevetArgentRegistrationModel.js";
import BrevetArgentSession from "../Models/brevetArgentSessionModel.js";
import Club from "../Models/clubModel.js";
import Competition from "../Models/competitionModel.js";
import CompetitionRace from "../Models/competitionRaceModel.js";
import LicenseCounter from "../Models/licenseCounterModel.js";
import OfficialResult from "../Models/officialResultModel.js";
import { getSeasonYear } from "../Services/categoryAssignmentService.js";

const TEST_MARK_COUNT = 10;
const PARTICIPATION_STATUSES = ["ok", "dns", "dnf", "dsq", "hors_course"];

const isValidId = (id) => mongoose.isObjectIdOrHexString(id);

const getClassicCompetitionIds = () =>
  Competition.distinct("_id", { discipline: "classic" });

const getClassicParticipantIds = async (athleteIds, competitionIds) => {
  if (!athleteIds.length || !competitionIds.length) {
    return new Set();
  }

  const [officialResults, completedRaces] = await Promise.all([
    OfficialResult.find({
      competition: { $in: competitionIds },
      entries: {
        $elemMatch: {
          athlete: { $in: athleteIds },
          status: { $in: PARTICIPATION_STATUSES },
        },
      },
    })
      .select("entries.athlete entries.status")
      .lean(),
    CompetitionRace.find({
      competition: { $in: competitionIds },
      status: "completed",
      lanes: {
        $elemMatch: {
          $and: [
            { $or: [{ athlete: { $in: athleteIds } }, { crew: { $in: athleteIds } }] },
            { registrationStatus: { $ne: "withdrawn" } },
            { "result.status": { $ne: "abs" } },
          ],
        },
      },
    })
      .select("lanes.athlete lanes.crew lanes.registrationStatus lanes.result.status")
      .lean(),
  ]);

  const athleteIdSet = new Set(athleteIds.map(String));
  const participants = new Set();

  for (const result of officialResults) {
    for (const entry of result.entries || []) {
      const athleteId = String(entry.athlete);
      if (
        athleteIdSet.has(athleteId) &&
        PARTICIPATION_STATUSES.includes(entry.status)
      ) {
        participants.add(athleteId);
      }
    }
  }

  for (const race of completedRaces) {
    for (const lane of race.lanes || []) {
      if (
        lane.registrationStatus === "withdrawn" ||
        lane.result?.status === "abs"
      ) {
        continue;
      }
      const laneAthletes = [
        ...(lane.athlete ? [lane.athlete] : []),
        ...(Array.isArray(lane.crew) ? lane.crew : []),
      ];
      for (const athlete of laneAthletes) {
        const athleteId = String(athlete);
        if (athleteIdSet.has(athleteId)) {
          participants.add(athleteId);
        }
      }
    }
  }

  return participants;
};

const resolveClubId = (req, requestedClubId) =>
  req.user.role === "admin" ? requestedClubId : req.user.clubId;

const loadSession = async (sessionId, res) => {
  if (!isValidId(sessionId)) {
    res.status(400).json({ message: "Invalid Brevet Argent session identifier" });
    return null;
  }
  const session = await BrevetArgentSession.findById(sessionId);
  if (!session) {
    res.status(404).json({ message: "Brevet Argent session not found" });
    return null;
  }
  return session;
};

const brevetAthletePopulation = {
  path: "athlete",
  select:
    "firstName lastName firstNameAr lastNameAr birthDate licenseNumber hasBrevetArgent memberships",
  populate: {
    path: "memberships.club",
    select: "name nameAr code",
  },
};

const resolveRegistrationClub = (registration, seasonYear) => {
  if (registration.club) return registration.club;
  const memberships = (registration.athlete?.memberships || [])
    .filter(
      (membership) =>
        membership.season === seasonYear &&
        membership.status === "active" &&
        membership.club,
    )
    .sort(
      (left, right) =>
        Number(right.membershipType === "primary") -
        Number(left.membershipType === "primary"),
    );
  return memberships[0]?.club || null;
};

const normalizeRegistrationClub = (registration, seasonYear) => {
  const { memberships = [], ...athlete } = registration.athlete || {};
  return {
    ...registration,
    athlete: registration.athlete ? athlete : null,
    club: resolveRegistrationClub(registration, seasonYear),
  };
};

export const listBrevetArgentSessions = asyncHandler(async (req, res) => {
  const filter = req.user.role === "admin" ? {} : { registrationOpen: true };
  const sessions = await BrevetArgentSession.find(filter)
    .sort({ testDate: -1, createdAt: -1 })
    .lean();
  res.json(sessions);
});

export const createBrevetArgentSession = asyncHandler(async (req, res) => {
  const {
    name,
    testDate,
    location = "",
    coach = "",
    committee = "",
    isHistorical = false,
  } = req.body;
  const parsedDate = new Date(testDate);

  if (
    typeof name !== "string" ||
    !name.trim() ||
    !testDate ||
    Number.isNaN(parsedDate.getTime()) ||
    typeof isHistorical !== "boolean"
  ) {
    return res.status(400).json({
      message: "A session name, valid test date, and boolean historical flag are required",
    });
  }

  const session = await BrevetArgentSession.create({
    name: name.trim(),
    testDate: parsedDate,
    location,
    coach,
    committee,
    isHistorical,
    registrationOpen: !isHistorical,
    createdBy: req.user.id,
  });
  res.status(201).json(session);
});

export const updateBrevetArgentSession = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;

  if (typeof req.body.registrationOpen !== "boolean") {
    return res.status(400).json({ message: "registrationOpen must be a boolean" });
  }
  if (session.isHistorical && req.body.registrationOpen) {
    return res.status(409).json({
      message: "Historical sessions cannot be opened for club registration",
    });
  }

  session.registrationOpen = req.body.registrationOpen;
  await session.save();
  res.json(session);
});

export const listBrevetEligibleAthletes = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;

  if (session.isHistorical) {
    return res.status(409).json({
      message: "Historical sessions are managed by federation administrators",
    });
  }
  if (req.user.role === "club_manager" && !session.registrationOpen) {
    return res.status(409).json({ message: "Registration for this test is closed" });
  }

  const clubId = resolveClubId(req, req.query.clubId);
  if (!isValidId(clubId)) {
    return res.status(400).json({ message: "A valid club identifier is required" });
  }

  const athletes = await Athlete.find({
    memberships: {
      $elemMatch: {
        club: new mongoose.Types.ObjectId(clubId),
        season: getSeasonYear(),
        status: "active",
      },
    },
    hasBrevetArgent: { $ne: true },
  })
    .select("firstName lastName firstNameAr lastNameAr birthDate licenseNumber")
    .sort({ lastName: 1, firstName: 1 })
    .lean();

  const classicCompetitionIds = await getClassicCompetitionIds();
  const classicParticipants = await getClassicParticipantIds(
    athletes.map((athlete) => athlete._id),
    classicCompetitionIds,
  );
  res.json(
    athletes.filter((athlete) => !classicParticipants.has(String(athlete._id))),
  );
});

export const registerBrevetAthletes = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Historical sessions are managed by federation administrators",
    });
  }
  if (req.user.role === "club_manager" && !session.registrationOpen) {
    return res.status(409).json({ message: "Registration for this test is closed" });
  }

  const { athleteIds } = req.body;
  const clubId = resolveClubId(req, req.body.clubId);
  if (!isValidId(clubId)) {
    return res.status(400).json({ message: "A valid club identifier is required" });
  }
  if (
    !Array.isArray(athleteIds) ||
    athleteIds.length === 0 ||
    athleteIds.some((id) => !isValidId(id)) ||
    new Set(athleteIds.map(String)).size !== athleteIds.length
  ) {
    return res.status(400).json({
      message: "Choose one or more unique athletes with valid identifiers",
    });
  }

  const club = await Club.findById(clubId).select("_id");
  if (!club) {
    return res.status(404).json({ message: "Club not found" });
  }

  const athletes = await Athlete.find({
    _id: { $in: athleteIds },
    memberships: {
      $elemMatch: {
        club: club._id,
        season: getSeasonYear(),
        status: "active",
      },
    },
    hasBrevetArgent: { $ne: true },
  }).select("_id");

  if (athletes.length !== athleteIds.length) {
    return res.status(400).json({
      message: "Every selected athlete must be an active member of your club and not already hold the Brevet Argent",
    });
  }

  const classicParticipants = await getClassicParticipantIds(
    athleteIds,
    await getClassicCompetitionIds(),
  );
  if (classicParticipants.size > 0) {
    return res.status(400).json({
      message: "Athletes who have participated in classic rowing are not eligible for this test",
    });
  }

  const existingAthleteIds = await BrevetArgentRegistration.distinct("athlete", {
    session: session._id,
    athlete: { $in: athleteIds },
  });
  if (existingAthleteIds.length > 0) {
    return res.status(409).json({
      message: "One or more athletes are already registered for this test session",
    });
  }

  try {
    const registrations = await BrevetArgentRegistration.insertMany(
      athletes.map((athlete) => ({
        session: session._id,
        athlete: athlete._id,
        club: club._id,
      })),
    );
    res.status(201).json({ registered: registrations.length });
  } catch (error) {
    if (error?.code === 11000 || error?.writeErrors?.some((item) => item.code === 11000)) {
      return res.status(409).json({
        message: "One or more athletes are already registered for this test session",
      });
    }
    throw error;
  }
});

export const adminRegisterBrevetAthlete = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Use historical results to record athletes for an archived test",
    });
  }

  const { athleteId, clubId } = req.body;
  if (!isValidId(athleteId) || !isValidId(clubId)) {
    return res.status(400).json({
      message: "A valid athlete and club are required",
    });
  }

  const [athlete, club] = await Promise.all([
    Athlete.findOne({
      _id: athleteId,
      memberships: {
        $elemMatch: {
          club: clubId,
          season: getSeasonYear(),
          status: "active",
        },
      },
    }).select("_id"),
    Club.findById(clubId).select("_id"),
  ]);
  if (!athlete) {
    return res.status(400).json({
      message: "The athlete must be an active member of the selected club this season",
    });
  }
  if (!club) return res.status(404).json({ message: "Club not found" });

  if (
    await BrevetArgentRegistration.exists({
      session: session._id,
      athlete: athlete._id,
    })
  ) {
    return res.status(409).json({
      message: "This athlete is already registered for the selected test",
    });
  }

  let registration;
  try {
    registration = await BrevetArgentRegistration.create({
      session: session._id,
      athlete: athlete._id,
      club: club._id,
      source: "club",
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        message: "This athlete is already registered for the selected test",
      });
    }
    throw error;
  }

  const populatedRegistration = await BrevetArgentRegistration.findById(
    registration._id,
  )
    .populate(
      "athlete",
      "firstName lastName firstNameAr lastNameAr birthDate licenseNumber hasBrevetArgent",
    )
    .populate("club", "name nameAr code")
    .lean();
  res.status(201).json(populatedRegistration);
});

export const listMyBrevetRegistrations = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  const clubId = resolveClubId(req, req.query.clubId);
  if (!isValidId(clubId)) {
    return res.status(400).json({ message: "A valid club identifier is required" });
  }

  const registrations = await BrevetArgentRegistration.find({
    session: session._id,
    club: clubId,
  })
    .select("athlete club")
    .populate(
      "athlete",
      "firstName lastName firstNameAr lastNameAr licenseNumber hasBrevetArgent",
    )
    .lean();
  res.json(
    registrations.map((registration) => ({
      _id: registration._id,
      athlete: registration.athlete,
      hasBrevetArgent: Boolean(registration.athlete?.hasBrevetArgent),
    })),
  );
});

export const removeBrevetRegistration = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (!isValidId(req.params.registrationId)) {
    return res.status(400).json({ message: "Invalid registration identifier" });
  }

  const registration = await BrevetArgentRegistration.findOne({
    _id: req.params.registrationId,
    session: session._id,
  });
  if (!registration) {
    return res.status(404).json({ message: "Brevet Argent registration not found" });
  }
  if (registration.attendanceStatus === "absent") {
    return res.status(409).json({
      message: "Mark the athlete as present before recording a test result",
    });
  }
  if (registration.source === "historical") {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Only an administrator can remove historical records" });
    }
    await registration.deleteOne();
    return res.status(204).end();
  }
  if (
    req.user.role === "club_manager" &&
    (registration.club.toString() !== req.user.clubId || !session.registrationOpen)
  ) {
    return res.status(403).json({ message: "You cannot remove this registration" });
  }
  if (registration.result !== "registered") {
    return res.status(409).json({ message: "An evaluated registration cannot be removed" });
  }

  await registration.deleteOne();
  res.status(204).end();
});

export const listBrevetSessionRegistrations = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;

  const registrations = await BrevetArgentRegistration.find({
    session: session._id,
  })
    .populate(brevetAthletePopulation)
    .populate("club", "name nameAr code")
    .sort({ "club.name": 1, "athlete.lastName": 1 })
    .lean();
  res.json(
    registrations.map((registration) =>
      normalizeRegistrationClub(
        registration,
        getSeasonYear(session.testDate),
      ),
    ),
  );
});

const getNextDiplomaNumber = async (year) => {
  const key = `brevet-argent-${year}`;
  let counter;
  try {
    counter = await LicenseCounter.findOneAndUpdate(
      { key },
      { $inc: { sequenceValue: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    counter = await LicenseCounter.findOneAndUpdate(
      { key },
      { $inc: { sequenceValue: 1 } },
      { new: true },
    );
  }
  return `${year}-${String(counter.sequenceValue).padStart(3, "0")}`;
};

export const recordBrevetResult = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Historical results cannot issue a new diploma",
    });
  }
  if (!isValidId(req.params.registrationId)) {
    return res.status(400).json({ message: "Invalid registration identifier" });
  }

  const { marks } = req.body;
  if (
    !Array.isArray(marks) ||
    marks.length !== TEST_MARK_COUNT ||
    marks.some(
      (mark) =>
        ![0, 1, false, true].includes(mark),
    )
  ) {
    return res.status(400).json({
      message: "Provide one pass/fail mark for each of the ten test criteria",
    });
  }

  const normalizedMarks = marks.map((mark) => (mark === 1 || mark === true ? 1 : 0));
  const score = normalizedMarks.reduce((total, mark) => total + mark, 0);
  const registration = await BrevetArgentRegistration.findOne({
    _id: req.params.registrationId,
    session: session._id,
  });
  if (!registration) {
    return res.status(404).json({ message: "Brevet Argent registration not found" });
  }
  if (registration.diplomaNumber && score < 9) {
    return res.status(409).json({
      message: "An issued diploma cannot be changed to a failing result",
    });
  }

  if (score >= 9 && !registration.diplomaNumber) {
    const year = new Date(session.testDate).getUTCFullYear();
    registration.diplomaNumber = await getNextDiplomaNumber(year);
  }
  registration.marks = normalizedMarks;
  registration.score = score;
  registration.result = score >= 9 ? "passed" : "failed";
  registration.attendanceStatus = "present";
  registration.evaluatedAt = new Date();
  registration.evaluatedBy = req.user.id;
  await registration.save();

  if (score >= 9) {
    await Athlete.updateOne(
      { _id: registration.athlete },
      { $set: { hasBrevetArgent: true } },
    );
  }

  res.json(registration);
});

export const updateBrevetAttendance = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Attendance cannot be changed for historical test records",
    });
  }
  if (!isValidId(req.params.registrationId)) {
    return res.status(400).json({ message: "Invalid registration identifier" });
  }
  if (!["present", "absent"].includes(req.body.attendanceStatus)) {
    return res.status(400).json({
      message: "attendanceStatus must be present or absent",
    });
  }

  const registration = await BrevetArgentRegistration.findOne({
    _id: req.params.registrationId,
    session: session._id,
  });
  if (!registration) {
    return res.status(404).json({ message: "Brevet Argent registration not found" });
  }
  if (registration.result !== "registered") {
    return res.status(409).json({
      message: "Attendance can only be changed before the result is evaluated",
    });
  }

  registration.attendanceStatus = req.body.attendanceStatus;
  await registration.save();
  res.json(registration);
});

export const getBrevetDiplomaData = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Diplomas cannot be generated from historical test records",
    });
  }
  if (!isValidId(req.params.registrationId)) {
    return res.status(400).json({ message: "Invalid registration identifier" });
  }
  const registration = await BrevetArgentRegistration.findOne({
    _id: req.params.registrationId,
    session: session._id,
    result: "passed",
  })
    .populate(
      "athlete",
      "firstName lastName firstNameAr lastNameAr licenseNumber",
    )
    .populate("club", "name nameAr")
    .lean();
  if (!registration || !registration.diplomaNumber) {
    return res.status(404).json({ message: "A passed test with an issued diploma was not found" });
  }

  res.json({
    athlete: registration.athlete,
    club: registration.club,
    testDate: session.testDate,
    diplomaNumber: registration.diplomaNumber,
  });
});

export const exportBrevetUmpireWorkbook = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (session.isHistorical) {
    return res.status(409).json({
      message: "Historical sessions do not have an umpire workbook",
    });
  }
  if (!isValidId(req.params.clubId)) {
    return res.status(400).json({ message: "Invalid club identifier" });
  }

  const seasonYear = getSeasonYear(session.testDate);
  const allSessionRegistrations = await BrevetArgentRegistration.find({
    session: session._id,
  })
    .populate(brevetAthletePopulation)
    .populate("club", "name nameAr code")
    .sort({ "athlete.lastName": 1, "athlete.firstName": 1 })
    .lean();
  const registrations = allSessionRegistrations
    .map((registration) =>
      normalizeRegistrationClub(registration, seasonYear),
    )
    .filter(
      (registration) =>
        String(registration.club?._id || "") === req.params.clubId,
    );
  if (!registrations.length) {
    return res.status(404).json({ message: "This club has no athletes registered for the session" });
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(
    new URL("../Templates/Test-Brevet-Vierge.xlsx", import.meta.url),
  );
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return res.status(500).json({ message: "The Brevet Argent workbook template has no worksheet" });
  }
  const firstAthleteRow = 17;
  const templateAthleteCount = 20;
  const firstFooterRow = firstAthleteRow + templateAthleteCount;
  const extraAthleteRows = registrations.length - templateAthleteCount;
  if (extraAthleteRows > 0) {
    worksheet.insertRows(
      firstFooterRow,
      Array.from({ length: extraAthleteRows }, () => []),
      "i",
    );
    worksheet.pageSetup.fitToHeight = 0;
    worksheet.pageSetup.fitToWidth = 1;
    worksheet.pageSetup.printTitlesRow = "1:16";
  }

  const replaceLabelValue = (cell, value) => {
    const label = String(cell.value || "");
    const colonIndex = label.indexOf(":");
    cell.value = colonIndex >= 0 ? `${label.slice(0, colonIndex + 1)} ${value}` : value;
  };
  const club = registrations[0].club;
  const clubDisplayName = club.nameAr || club.name || club.code || "";
  replaceLabelValue(worksheet.getCell("B4"), clubDisplayName);
  replaceLabelValue(
    worksheet.getCell("B5"),
    session.location || "المسطح المائي",
  );
  replaceLabelValue(
    worksheet.getCell("B7"),
    new Date(session.testDate).toLocaleDateString("fr-FR", { timeZone: "UTC" }),
  );
  const footerNameRow = 43 + Math.max(0, extraAthleteRows);
  worksheet.getCell(`C${footerNameRow}`).value = session.coach || "";
  worksheet.getCell(`E${footerNameRow}`).value = session.committee || "";

  registrations.forEach((registration, index) => {
    const rowNumber = firstAthleteRow + index;
    const athlete = registration.athlete;
    worksheet.getCell(`B${rowNumber}`).value = index + 1;
    worksheet.getCell(`C${rowNumber}`).value =
      `${athlete.firstNameAr || athlete.firstName || ""} ${athlete.lastNameAr || athlete.lastName || ""}`.trim();
    worksheet.getCell(`D${rowNumber}`).value = athlete.birthDate
      ? new Date(athlete.birthDate)
      : "";
    worksheet.getCell(`D${rowNumber}`).numFmt = "dd/mm/yyyy";
    worksheet.getCell(`E${rowNumber}`).value = athlete.licenseNumber || "";
  });

  const output = Buffer.from(await workbook.xlsx.writeBuffer());
  const clubName = (club.name || club.code || "club")
    .normalize("NFKD")
    .replace(/[^\w-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  const filename = `brevet-argent-${clubName || "club"}-${new Date(session.testDate)
    .toISOString()
    .slice(0, 10)}.xlsx`;
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  res.send(output);
});

export const listLegacyClassicParticipants = asyncHandler(async (_req, res) => {
  const competitionIds = await getClassicCompetitionIds();
  if (!competitionIds.length) return res.json([]);

  const [officialResults, raceParticipants] = await Promise.all([
    OfficialResult.find({
      competition: { $in: competitionIds },
      entries: { $elemMatch: { status: { $in: PARTICIPATION_STATUSES } } },
    })
      .select("entries.athlete entries.status")
      .lean(),
    CompetitionRace.aggregate([
      { $match: { competition: { $in: competitionIds }, status: "completed" } },
      { $unwind: "$lanes" },
      {
        $match: {
          "lanes.registrationStatus": { $ne: "withdrawn" },
          "lanes.result.status": { $ne: "abs" },
        },
      },
      {
        $project: {
          participants: {
            $setUnion: [
              {
                $cond: [
                  { $ne: ["$lanes.athlete", null] },
                  ["$lanes.athlete"],
                  [],
                ],
              },
              { $ifNull: ["$lanes.crew", []] },
            ],
          },
        },
      },
      { $unwind: "$participants" },
      { $group: { _id: "$participants" } },
    ]),
  ]);

  const participantIds = new Set(
    raceParticipants.map((participant) => String(participant._id)),
  );
  for (const result of officialResults) {
    for (const entry of result.entries || []) {
      if (PARTICIPATION_STATUSES.includes(entry.status) && entry.athlete) {
        participantIds.add(String(entry.athlete));
      }
    }
  }

  const validParticipantIds = [...participantIds].filter(isValidId);
  if (!validParticipantIds.length) return res.json([]);

  const athletes = await Athlete.find({
    _id: { $in: validParticipantIds },
    hasBrevetArgent: { $ne: true },
  })
    .select("firstName lastName firstNameAr lastNameAr licenseNumber memberships")
    .populate("memberships.club", "name nameAr code")
    .sort({ lastName: 1, firstName: 1 })
    .lean();
  res.json(athletes);
});

export const searchBrevetAthletes = asyncHandler(async (req, res) => {
  const query = String(req.query.q || "").trim().slice(0, 80);
  if (!query) return res.json([]);

  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matcher = new RegExp(escapedQuery, "i");
  const athletes = await Athlete.find({
    $or: [
      { firstName: matcher },
      { lastName: matcher },
      { firstNameAr: matcher },
      { lastNameAr: matcher },
      { licenseNumber: matcher },
    ],
  })
    .select("firstName lastName firstNameAr lastNameAr licenseNumber hasBrevetArgent memberships")
    .populate("memberships.club", "name nameAr code")
    .sort({ lastName: 1, firstName: 1 })
    .limit(20)
    .lean();
  res.json(
    athletes.map((athlete) => ({
      ...athlete,
      activeClubs: (athlete.memberships || [])
        .filter(
          (membership) =>
            membership.season === getSeasonYear() &&
            membership.status === "active" &&
            membership.club,
        )
        .map((membership) => ({
          ...membership.club,
          season: membership.season,
        })),
    })),
  );
});

const validateHistoricalResult = (result, score) => {
  const hasScore = score !== undefined && score !== null && score !== "";
  if (!["registered", "passed", "failed"].includes(result)) {
    return { error: "Choose registered, passed, or failed for the historical result" };
  }
  if (
    (hasScore && (!Number.isInteger(score) || score < 0 || score > TEST_MARK_COUNT)) ||
    (result === "registered" && hasScore)
  ) {
    return { error: "Historical scores must be whole numbers from 0 to 10 and require a result" };
  }
  if (result === "passed" && hasScore && score < 9) {
    return { error: "A recorded score below 9/10 cannot be marked as passed" };
  }
  if (result === "failed" && hasScore && score >= 9) {
    return { error: "A recorded score of 9/10 or higher must be marked as passed" };
  }
  return { score: hasScore ? score : undefined };
};

export const addHistoricalBrevetResult = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (!session.isHistorical) {
    return res.status(409).json({
      message: "Manual historical results can only be added to historical sessions",
    });
  }

  const { athleteId, clubId, result, score } = req.body;
  if (!isValidId(athleteId)) {
    return res.status(400).json({ message: "A valid athlete identifier is required" });
  }
  if (clubId && !isValidId(clubId)) {
    return res.status(400).json({ message: "Invalid club identifier" });
  }
  const validation = validateHistoricalResult(result, score);
  if (validation.error) return res.status(400).json({ message: validation.error });

  const athlete = await Athlete.findById(athleteId).select("_id");
  if (!athlete) return res.status(404).json({ message: "Athlete not found" });
  let club;
  if (clubId) {
    club = await Club.findById(clubId).select("_id");
    if (!club) return res.status(404).json({ message: "Club not found" });
  }
  if (
    await BrevetArgentRegistration.exists({
      session: session._id,
      athlete: athlete._id,
    })
  ) {
    return res.status(409).json({
      message: "This athlete already has a record for the selected test session",
    });
  }

  let registration;
  try {
    registration = await BrevetArgentRegistration.create({
      session: session._id,
      athlete: athlete._id,
      club: club?._id,
      source: "historical",
      result,
      score: validation.score,
      evaluatedAt: result === "registered" ? undefined : session.testDate,
      evaluatedBy: result === "registered" ? undefined : req.user.id,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        message: "This athlete already has a record for the selected test session",
      });
    }
    throw error;
  }

  if (result === "passed") {
    await Athlete.updateOne(
      { _id: athlete._id },
      { $set: { hasBrevetArgent: true } },
    );
  }

  const populatedRegistration = await BrevetArgentRegistration.findById(
    registration._id,
  )
    .populate(
      "athlete",
      "firstName lastName firstNameAr lastNameAr birthDate licenseNumber hasBrevetArgent",
    )
    .populate("club", "name nameAr code")
    .lean();
  res.status(201).json(populatedRegistration);
});

export const updateHistoricalBrevetResult = asyncHandler(async (req, res) => {
  const session = await loadSession(req.params.sessionId, res);
  if (!session) return;
  if (!session.isHistorical) {
    return res.status(409).json({
      message: "Historical results can only be updated in historical sessions",
    });
  }
  if (!isValidId(req.params.registrationId)) {
    return res.status(400).json({ message: "Invalid registration identifier" });
  }

  const { result, score } = req.body;
  const validation = validateHistoricalResult(result, score);
  if (validation.error) return res.status(400).json({ message: validation.error });

  const registration = await BrevetArgentRegistration.findOne({
    _id: req.params.registrationId,
    session: session._id,
    source: "historical",
  });
  if (!registration) {
    return res.status(404).json({ message: "Historical Brevet record not found" });
  }
  registration.result = result;
  registration.score = validation.score;
  registration.evaluatedAt = result === "registered" ? undefined : session.testDate;
  registration.evaluatedBy = result === "registered" ? undefined : req.user.id;
  await registration.save();

  if (result === "passed") {
    await Athlete.updateOne(
      { _id: registration.athlete },
      { $set: { hasBrevetArgent: true } },
    );
  }

  const updatedRegistration = await BrevetArgentRegistration.findById(
    registration._id,
  )
    .populate(
      "athlete",
      "firstName lastName firstNameAr lastNameAr birthDate licenseNumber hasBrevetArgent",
    )
    .populate("club", "name nameAr code")
    .lean();
  res.json(updatedRegistration);
});

export const awardLegacyClassicParticipant = asyncHandler(async (req, res) => {
  if (!isValidId(req.params.athleteId)) {
    return res.status(400).json({ message: "Invalid athlete identifier" });
  }
  const athlete = await Athlete.findById(req.params.athleteId).select("_id hasBrevetArgent");
  if (!athlete) return res.status(404).json({ message: "Athlete not found" });
  if (athlete.hasBrevetArgent) {
    return res.status(409).json({ message: "The athlete already holds the Brevet Argent" });
  }

  const participantIds = await getClassicParticipantIds(
    [athlete._id],
    await getClassicCompetitionIds(),
  );
  if (!participantIds.has(String(athlete._id))) {
    return res.status(400).json({
      message: "This athlete has no recorded participation in classic rowing",
    });
  }

  athlete.hasBrevetArgent = true;
  await athlete.save();
  res.json({ athleteId: athlete._id, hasBrevetArgent: true });
});

export const updateAthleteBrevetStatus = asyncHandler(async (req, res) => {
  if (!isValidId(req.params.athleteId)) {
    return res.status(400).json({ message: "Invalid athlete identifier" });
  }
  if (typeof req.body.hasBrevetArgent !== "boolean") {
    return res.status(400).json({ message: "hasBrevetArgent must be a boolean" });
  }

  const athlete = await Athlete.findById(req.params.athleteId).select("_id");
  if (!athlete) return res.status(404).json({ message: "Athlete not found" });
  if (!req.body.hasBrevetArgent) {
    const recordedPass = await BrevetArgentRegistration.exists({
      athlete: athlete._id,
      result: "passed",
    });
    if (recordedPass) {
      return res.status(409).json({
        message: "An athlete with a recorded passing result cannot have their Brevet Argent status removed",
      });
    }
  }

  await Athlete.updateOne(
    { _id: athlete._id },
    { $set: { hasBrevetArgent: req.body.hasBrevetArgent } },
  );
  res.json({ athleteId: athlete._id, hasBrevetArgent: req.body.hasBrevetArgent });
});
