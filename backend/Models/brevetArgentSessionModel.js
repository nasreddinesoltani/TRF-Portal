import mongoose from "mongoose";

const brevetArgentSessionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    testDate: {
      type: Date,
      required: true,
    },
    location: {
      type: String,
      trim: true,
    },
    coach: {
      type: String,
      trim: true,
    },
    committee: {
      type: String,
      trim: true,
    },
    isHistorical: {
      type: Boolean,
      default: false,
    },
    registrationOpen: {
      type: Boolean,
      default() {
        return !this.isHistorical;
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

brevetArgentSessionSchema.index({ testDate: -1 });

const BrevetArgentSession = mongoose.model(
  "BrevetArgentSession",
  brevetArgentSessionSchema,
);

export default BrevetArgentSession;
