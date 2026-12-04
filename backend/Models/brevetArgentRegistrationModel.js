import mongoose from "mongoose";

const brevetArgentRegistrationSchema = new mongoose.Schema(
  {
    session: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BrevetArgentSession",
      required: true,
      index: true,
    },
    athlete: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Athlete",
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: ["club", "historical"],
      default: "club",
      immutable: true,
    },
    club: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Club",
      required() {
        return this.source !== "historical";
      },
      index: true,
    },
    marks: {
      type: [Number],
      default: () => [],
      validate: {
        validator(value) {
          return (
            (value.length === 0 || value.length === 10) &&
            value.every((mark) => mark === 0 || mark === 1)
          );
        },
        message: "Brevet Argent results must contain ten binary marks",
      },
    },
    score: {
      type: Number,
      min: 0,
      max: 10,
    },
    result: {
      type: String,
      enum: ["registered", "failed", "passed"],
      default: "registered",
    },
    attendanceStatus: {
      type: String,
      enum: ["pending", "present", "absent"],
      default: "pending",
    },
    diplomaNumber: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    evaluatedAt: {
      type: Date,
    },
    evaluatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

brevetArgentRegistrationSchema.index(
  { session: 1, athlete: 1 },
  { unique: true, name: "brevet_argent_session_athlete_unique" },
);
brevetArgentRegistrationSchema.index(
  { session: 1, club: 1 },
  { name: "brevet_argent_session_club_lookup" },
);

const BrevetArgentRegistration = mongoose.model(
  "BrevetArgentRegistration",
  brevetArgentRegistrationSchema,
);

export default BrevetArgentRegistration;
