import express from "express";
import {
  awardLegacyClassicParticipant,
  adminRegisterBrevetAthlete,
  addHistoricalBrevetResult,
  createBrevetArgentSession,
  exportBrevetUmpireWorkbook,
  getBrevetDiplomaData,
  listBrevetArgentSessions,
  listBrevetEligibleAthletes,
  listBrevetSessionRegistrations,
  listLegacyClassicParticipants,
  listMyBrevetRegistrations,
  recordBrevetResult,
  registerBrevetAthletes,
  removeBrevetRegistration,
  searchBrevetAthletes,
  updateAthleteBrevetStatus,
  updateBrevetAttendance,
  updateBrevetArgentSession,
  updateHistoricalBrevetResult,
} from "../Controllers/brevetArgentController.js";
import { allowRoles, protect } from "../Middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);

router.get(
  "/sessions",
  allowRoles("admin", "club_manager"),
  listBrevetArgentSessions,
);
router.post(
  "/sessions",
  allowRoles("admin"),
  createBrevetArgentSession,
);
router.patch(
  "/sessions/:sessionId",
  allowRoles("admin"),
  updateBrevetArgentSession,
);
router.post(
  "/sessions/:sessionId/historical-results",
  allowRoles("admin"),
  addHistoricalBrevetResult,
);
router.post(
  "/sessions/:sessionId/admin-registrations",
  allowRoles("admin"),
  adminRegisterBrevetAthlete,
);
router.patch(
  "/sessions/:sessionId/historical-results/:registrationId",
  allowRoles("admin"),
  updateHistoricalBrevetResult,
);
router.get(
  "/sessions/:sessionId/eligible-athletes",
  allowRoles("admin", "club_manager"),
  listBrevetEligibleAthletes,
);
router.post(
  "/sessions/:sessionId/registrations",
  allowRoles("admin", "club_manager"),
  registerBrevetAthletes,
);
router.get(
  "/sessions/:sessionId/my-registrations",
  allowRoles("admin", "club_manager"),
  listMyBrevetRegistrations,
);
router.get(
  "/sessions/:sessionId/registrations",
  allowRoles("admin"),
  listBrevetSessionRegistrations,
);
router.delete(
  "/sessions/:sessionId/registrations/:registrationId",
  allowRoles("admin", "club_manager"),
  removeBrevetRegistration,
);
router.patch(
  "/sessions/:sessionId/registrations/:registrationId/result",
  allowRoles("admin"),
  recordBrevetResult,
);
router.patch(
  "/sessions/:sessionId/registrations/:registrationId/attendance",
  allowRoles("admin"),
  updateBrevetAttendance,
);
router.get(
  "/sessions/:sessionId/registrations/:registrationId/diploma",
  allowRoles("admin"),
  getBrevetDiplomaData,
);
router.get(
  "/sessions/:sessionId/clubs/:clubId/umpire-workbook",
  allowRoles("admin"),
  exportBrevetUmpireWorkbook,
);
router.get(
  "/legacy-classic-participants",
  allowRoles("admin"),
  listLegacyClassicParticipants,
);
router.get("/athletes", allowRoles("admin"), searchBrevetAthletes);
router.post(
  "/legacy-classic-participants/:athleteId/award",
  allowRoles("admin"),
  awardLegacyClassicParticipant,
);
router.patch(
  "/athletes/:athleteId/status",
  allowRoles("admin"),
  updateAthleteBrevetStatus,
);

export default router;
