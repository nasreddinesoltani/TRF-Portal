import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { jsPDF } from "jspdf";

GlobalWorkerOptions.workerSrc = pdfWorker;

const CERTIFICATE_TEMPLATE = "/templates/brevet-argent-2026-vierge.pdf";
const RENDER_SCALE = 4;

const formatTestDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("The test date on this diploma is invalid");
  }
  return date.toISOString().slice(0, 10);
};

const drawTextAtPdfPosition = (
  context,
  viewport,
  { text, x, y, size, color = "#111111", align = "left", direction = "ltr" },
) => {
  context.save();
  context.font = `bold ${size * RENDER_SCALE}px Arial, "Noto Naskh Arabic", serif`;
  context.fillStyle = color;
  context.textAlign = align;
  context.textBaseline = "alphabetic";
  context.direction = direction;
  context.fillText(text, x * RENDER_SCALE, viewport.height - y * RENDER_SCALE);
  context.restore();
};

export const renderBrevetDiplomaCanvas = async (data) => {
  const response = await fetch(CERTIFICATE_TEMPLATE);
  if (!response.ok) {
    throw new Error("Could not load the Brevet Argent diploma template");
  }

  const pdfData = new Uint8Array(await response.arrayBuffer());
  const sourceDocument = await getDocument({ data: pdfData }).promise;
  const page = await sourceDocument.getPage(1);
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not prepare the diploma for printing");
  }

  await page.render({ canvasContext: context, viewport }).promise;

  const athlete = data.athlete || {};
  const athleteName =
    `${athlete.firstNameAr || athlete.firstName || ""} ${athlete.lastNameAr || athlete.lastName || ""}`.trim();
  const clubName = data.club?.nameAr || data.club?.name || "";
  if (
    !athleteName ||
    !athlete.licenseNumber ||
    !clubName ||
    !data.diplomaNumber
  ) {
    throw new Error("The athlete or diploma details are incomplete");
  }

  drawTextAtPdfPosition(context, viewport, {
    text: athleteName,
    x: 420,
    y: 335,
    size: 60,
    color: "#d51b27",
    align: "center",
    direction: "rtl",
  });
  drawTextAtPdfPosition(context, viewport, {
    text: clubName,
    x: 439,
    y: 200,
    size: 32,
    color: "#d51b27",
    align: "center",
    direction: "rtl",
  });
  drawTextAtPdfPosition(context, viewport, {
    text: athlete.licenseNumber,
    x: 500,
    y: 172,
    size: 20,
  });
  drawTextAtPdfPosition(context, viewport, {
    text: formatTestDate(data.testDate),
    x: 188,
    y: 122,
    size: 16,
  });
  drawTextAtPdfPosition(context, viewport, {
    text: data.diplomaNumber,
    x: 175,
    y: 96,
    size: 14,
  });

  await sourceDocument.destroy();
  return canvas;
};

export const createBrevetDiplomaPdf = async (data) => {
  const canvas = await renderBrevetDiplomaCanvas(data);
  const output = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
    compress: true,
  });
  output.addImage(
    canvas.toDataURL("image/png"),
    "PNG",
    0,
    0,
    output.internal.pageSize.getWidth(),
    output.internal.pageSize.getHeight(),
  );
  return output;
};

export const downloadBrevetDiploma = async (data) => {
  const output = await createBrevetDiplomaPdf(data);
  output.save(`Brevet-Argent-${data.diplomaNumber}.pdf`);
};
