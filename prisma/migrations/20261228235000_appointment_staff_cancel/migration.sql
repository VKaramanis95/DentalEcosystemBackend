-- Staff can cancel a visit (with a reason), and suspending or closing an account cancels its upcoming visits.
ALTER TYPE "AppointmentCanceller" ADD VALUE 'STAFF';
