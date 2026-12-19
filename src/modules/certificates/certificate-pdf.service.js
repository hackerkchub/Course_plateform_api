/**
 * Pure Node.js Zero-Dependency PDF Certificate Generator
 * Generates valid standard PDF 1.4 landscape certificates (842 x 595 pt - Landscape A4)
 * Uses standard PDF Type 1 fonts (Helvetica, Helvetica-Bold) supported natively by all PDF viewers.
 */

import { BRAND_CONFIG, getVerificationBaseUrl } from '../../config/brand.js';

function escapePdfText(str) {
  if (!str) return '';
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function generateCertificatePdf(certificate) {
  const studentName = escapePdfText(certificate.student_name_snapshot || 'Valued Learner');
  const courseName = escapePdfText(certificate.course_name_snapshot || 'Course');
  const certNumber = escapePdfText(certificate.certificate_number || 'GDX-CERT');
  const orgName = escapePdfText(certificate.organization_snapshot || BRAND_CONFIG.organizationSnapshot);
  const verificationUrl = escapePdfText(getVerificationBaseUrl());
  const instructorName = escapePdfText(certificate.instructor_name_snapshot || 'Course Academic Team');
  
  const completionDate = certificate.course_completed_at
    ? new Date(certificate.course_completed_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const issueDate = certificate.issued_at
    ? new Date(certificate.issued_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  // Landscape A4 dimensions in points: 842 pt wide, 595 pt high
  // Stream instructions for graphics, text, and decorative borders:
  const streamLines = [
    'q',
    // Outer decorative border (Navy/Gold accent)
    '0.1 0.2 0.45 RG',
    '8 w',
    '30 30 782 535 re S',
    // Inner thin border
    '0.75 0.6 0.2 RG',
    '2 w',
    '40 40 762 515 re S',
    'Q',

    // Text Header: Organization
    'BT',
    '/F2 16 Tf',
    '0.2 0.25 0.35 rg',
    '1 0 0 1 70 510 Tm',
    `(${orgName}) Tj`,
    'ET',

    // Main Certificate Title
    'BT',
    '/F2 32 Tf',
    '0.08 0.18 0.42 rg',
    '1 0 0 1 190 440 Tm',
    '(CERTIFICATE OF COMPLETION) Tj',
    'ET',

    // Subtitle
    'BT',
    '/F1 14 Tf',
    '0.4 0.45 0.5 rg',
    '1 0 0 1 315 395 Tm',
    '(This is proudly presented to) Tj',
    'ET',

    // Student Name (Large Bold)
    'BT',
    '/F2 26 Tf',
    '0.1 0.1 0.15 rg',
    '1 0 0 1 120 345 Tm',
    `(${studentName}) Tj`,
    'ET',

    // Divider line under student name
    'q',
    '0.75 0.6 0.2 RG',
    '1.5 w',
    '120 335 m 722 335 l S',
    'Q',

    // Achievement description
    'BT',
    '/F1 13 Tf',
    '0.3 0.35 0.4 rg',
    '1 0 0 1 120 295 Tm',
    '(for successfully fulfilling all curriculum requirements, lessons, and evaluations for) Tj',
    'ET',

    // Course Name (Bold)
    'BT',
    '/F2 20 Tf',
    '0.08 0.18 0.42 rg',
    '1 0 0 1 120 255 Tm',
    `(${courseName}) Tj`,
    'ET',

    // Signatures & Dates footer
    'BT',
    '/F2 11 Tf',
    '0.2 0.2 0.2 rg',
    '1 0 0 1 120 160 Tm',
    `(${instructorName}) Tj`,
    '/F1 10 Tf',
    '0.4 0.4 0.4 rg',
    '1 0 0 1 120 145 Tm',
    '(Course Instructor / Academic Dean) Tj',
    'ET',

    'BT',
    '/F2 11 Tf',
    '0.2 0.2 0.2 rg',
    '1 0 0 1 540 160 Tm',
    `(${completionDate}) Tj`,
    '/F1 10 Tf',
    '0.4 0.4 0.4 rg',
    '1 0 0 1 540 145 Tm',
    '(Date of Completion) Tj',
    'ET',

    // Bottom verification details & certificate number
    'BT',
    '/F1 9 Tf',
    '0.45 0.5 0.55 rg',
    '1 0 0 1 120 75 Tm',
    `(Certificate Number: ${certNumber}   |   Issued: ${issueDate}   |   Status: Verified) Tj`,
    '1 0 0 1 120 60 Tm',
    `(Official Verification: ${verificationUrl}) Tj`,
    'ET',
  ];

  const contentStream = streamLines.join('\n');
  const streamLength = Buffer.byteLength(contentStream, 'latin1');

  // Build PDF Objects
  const objects = [];

  // Object 1: Catalog
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');

  // Object 2: Pages
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');

  // Object 3: Page
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj'
  );

  // Object 4: Font F1 (Helvetica regular)
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');

  // Object 5: Font F2 (Helvetica bold)
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  // Object 6: Contents Stream
  objects.push(`6 0 obj\n<< /Length ${streamLength} >>\nstream\n${contentStream}\nendstream\nendobj`);

  // Assemble full PDF with cross-reference table and trailer
  let output = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(output, 'latin1'));
    output += objects[i] + '\n';
  }

  const xrefOffset = Buffer.byteLength(output, 'latin1');
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;

  for (let i = 0; i < offsets.length; i++) {
    const offStr = String(offsets[i]).padStart(10, '0');
    output += `${offStr} 00000 n \n`;
  }

  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(output, 'latin1');
}
