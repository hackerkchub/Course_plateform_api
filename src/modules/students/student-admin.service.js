import { findAdminStudents, findAdminStudentProfileById } from './student-admin.repository.js';

export class StudentAdminError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'StudentAdminError';
    this.statusCode = statusCode;
  }
}

export async function searchAdminStudents(filters = {}) {
  return findAdminStudents(filters);
}

export async function getAdminStudentProfile(studentId) {
  const profile = await findAdminStudentProfileById(studentId);
  if (!profile) {
    throw new StudentAdminError('Student profile not found', 404);
  }
  return profile;
}

export default {
  StudentAdminError,
  searchAdminStudents,
  getAdminStudentProfile,
};
