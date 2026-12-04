import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const CRITERION_COUNT = 10;

const headers = [
  "No.",
  "Athlete",
  "License number",
  "Club",
  "Attendance",
  ...Array.from({ length: CRITERION_COUNT }, (_, index) => `Criterion ${index + 1}`),
  "Score / 10",
  "Result",
  "Diploma number",
];

const getAthleteName = (athlete = {}) =>
  `${athlete.firstName || ""} ${athlete.lastName || ""}`.trim() ||
  `${athlete.firstNameAr || ""} ${athlete.lastNameAr || ""}`.trim() ||
  "Unknown athlete";

const getClubName = (club) =>
  club?.nameAr || club?.name || club?.code || "Club not linked";

const getAttendance = (registration) => {
  if (registration.source === "historical") return "Not recorded";
  switch (registration.attendanceStatus) {
    case "present":
      return "Present";
    case "absent":
      return "Absent";
    default:
      return "Pending";
  }
};

const getResult = (registration) => {
  switch (registration.result) {
    case "passed":
      return "Passed";
    case "failed":
      return "Failed";
    default:
      return registration.source === "historical" ? "Unknown" : "Not evaluated";
  }
};

const toRows = (registrations) =>
  registrations.map((registration, index) => {
    const marks =
      Array.isArray(registration.marks) &&
      registration.marks.length === CRITERION_COUNT
        ? registration.marks
        : Array(CRITERION_COUNT).fill("—");

    return [
      index + 1,
      getAthleteName(registration.athlete),
      registration.athlete?.licenseNumber || "—",
      getClubName(registration.club),
      getAttendance(registration),
      ...marks,
      registration.score ?? "—",
      getResult(registration),
      registration.diplomaNumber || "—",
    ];
  });

const getTestDate = (session) => {
  const date = new Date(session.testDate);
  if (Number.isNaN(date.getTime())) {
    throw new Error("The selected session has an invalid test date");
  }
  return date.toISOString().slice(0, 10);
};

const getFileName = (session, extension) => {
  const safeSessionName = (session.name || "session")
    .normalize("NFKD")
    .replace(/[^\w-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `brevet-argent-results-${safeSessionName || "session"}-${getTestDate(session)}.${extension}`;
};

export const downloadBrevetResultsExcel = async (registrations, session) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "TRF Portal";
  workbook.created = new Date();
  workbook.properties.title = `${session.name} — Brevet Argent results`;

  const worksheet = workbook.addWorksheet("Brevet Argent Results", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 3 }],
  });
  const columnWidths = [
    7, 28, 18, 30, 16,
    ...Array(CRITERION_COUNT).fill(13),
    12, 18, 20,
  ];
  worksheet.columns = columnWidths.map((width, index) => ({
    key: `column${index + 1}`,
    width,
  }));
  worksheet.mergeCells(1, 1, 1, headers.length);
  worksheet.mergeCells(2, 1, 2, headers.length);
  worksheet.getCell("A1").value = `${session.name} — Full results`;
  worksheet.getCell("A2").value =
    `Test date: ${getTestDate(session)} · Athletes: ${registrations.length}`;
  worksheet.getRow(3).values = headers;

  const titleRow = worksheet.getRow(1);
  titleRow.height = 26;
  titleRow.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  titleRow.alignment = { vertical: "middle", horizontal: "center" };
  titleRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF153E5C" },
  };

  const subtitleRow = worksheet.getRow(2);
  subtitleRow.height = 21;
  subtitleRow.font = { italic: true, color: { argb: "FF475569" } };
  subtitleRow.alignment = { vertical: "middle", horizontal: "center" };

  const headerRow = worksheet.getRow(3);
  headerRow.height = 30;
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.alignment = {
    vertical: "middle",
    horizontal: "center",
    wrapText: true,
  };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF25648A" },
  };

  toRows(registrations).forEach((row) => {
    const excelRow = worksheet.addRow(row);
    excelRow.alignment = { vertical: "middle" };
    excelRow.eachCell((cell, columnNumber) => {
      cell.border = {
        bottom: { style: "hair", color: { argb: "FFD1D5DB" } },
      };
      if (columnNumber === 1 || (columnNumber >= 5 && columnNumber <= 18)) {
        cell.alignment = { vertical: "middle", horizontal: "center" };
      }
    });
  });

  worksheet.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: 3, column: headers.length },
  };
  const output = await workbook.xlsx.writeBuffer();
  saveAs(
    new Blob([output], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    getFileName(session, "xlsx"),
  );
};

const registerReportFont = async (document) => {
  const response = await fetch("/fonts/Amiri-Regular.ttf");
  if (!response.ok) {
    throw new Error("Could not load the Arabic font for the results PDF");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const fontBase64 = window.btoa(binary);
  document.addFileToVFS("Amiri-Regular.ttf", fontBase64);
  document.addFont("Amiri-Regular.ttf", "Amiri", "normal");
  document.addFont("Amiri-Regular.ttf", "Amiri", "bold");
};

export const downloadBrevetResultsPdf = async (registrations, session) => {
  const document = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a3",
  });
  await registerReportFont(document);
  const pageWidth = document.internal.pageSize.getWidth();
  const pageHeight = document.internal.pageSize.getHeight();
  document.setFont("Amiri", "bold");
  document.setFontSize(15);
  document.text(`${session.name} — Full results`, pageWidth / 2, 10, {
    align: "center",
  });
  document.setFontSize(9);
  document.text(
    `Test date: ${getTestDate(session)} · Athletes: ${registrations.length}`,
    pageWidth / 2,
    16,
    { align: "center" },
  );

  autoTable(document, {
    startY: 21,
    head: [headers],
    body: toRows(registrations),
    margin: { left: 8, right: 8, bottom: 12 },
    styles: {
      font: "Amiri",
      fontSize: 8,
      cellPadding: 1.2,
      overflow: "linebreak",
      valign: "middle",
    },
    headStyles: {
      fillColor: [37, 100, 138],
      fontStyle: "bold",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: 42 },
      2: { cellWidth: 25, halign: "center" },
      3: { cellWidth: 45 },
      4: { cellWidth: 24, halign: "center" },
      ...Object.fromEntries(
        Array.from({ length: CRITERION_COUNT }, (_, index) => [
          index + 5,
          { cellWidth: 9, halign: "center" },
        ]),
      ),
      15: { cellWidth: 16, halign: "center" },
      16: { cellWidth: 26 },
      17: { cellWidth: 27, halign: "center" },
    },
    didDrawPage: ({ pageNumber }) => {
      document.setFont("Amiri", "normal");
      document.setFontSize(8);
      document.text(
        `Page ${pageNumber}`,
        pageWidth - 8,
        pageHeight - 5,
        { align: "right" },
      );
    },
  });
  document.save(getFileName(session, "pdf"));
};
