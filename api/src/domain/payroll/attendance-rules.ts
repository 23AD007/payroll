export const attendanceStatuses = ['Present', 'Half day', 'Absent', 'Paid leave', 'Unpaid leave'] as const;
export type AttendanceStatus = typeof attendanceStatuses[number];
export const payrollPolicyVersion = 'integration-v1';

export function requiresWorkplace(status: AttendanceStatus): boolean {
  return status === 'Present' || status === 'Half day';
}

export function requiresWorkItems(status: AttendanceStatus): boolean {
  return status !== 'Absent' && status !== 'Unpaid leave';
}
