class BookingError(Exception):
    """Base class for expected booking errors."""


class InvalidSlot(BookingError):
    """The requested start time is not a valid booking slot."""


class SlotAlreadyBooked(BookingError):
    """Another active booking already owns the requested slot."""


class BookingLimitReached(BookingError):
    """The caller already holds as many upcoming bookings as one identity may."""


class AppointmentNotFound(BookingError):
    """The requested appointment does not exist."""


class AccessDeniedError(BookingError):
    """The caller does not have permission to access or modify this appointment."""


class ExportUnauthenticated(BookingError):
    """The export request has no valid API key."""


class ExportForbidden(BookingError):
    """The caller is authenticated but not allowed to export this scope."""


class InvalidExportRange(BookingError):
    """The requested export date window is invalid."""


class InvalidTransition(BookingError):
    """The appointment's status does not allow this action."""


class CancellationClosed(BookingError):
    """It is too close to the appointment for the patient to cancel it."""


class CheckInClosed(BookingError):
    """The appointment cannot be checked in at this time."""


class NoShowTooEarly(BookingError):
    """The patient may still arrive, so the appointment cannot be marked as a no-show yet."""


class DoctorUnavailable(BookingError):
    """The doctor is off during the requested slot."""


class PatientTimeConflict(BookingError):
    """The patient already has an active appointment at an overlapping time."""


class SpecialtyDailyLimitReached(BookingError):
    """The patient already has an appointment in this specialty on that day."""


class DoctorNotFound(BookingError):
    """The doctor does not exist or does not take appointments."""


class SpecialtyNotFound(BookingError):
    """The specialty does not exist."""


class TimeOffNotFound(BookingError):
    """The time off entry does not exist."""


class InvalidSchedule(BookingError):
    """Working hours or time off are not valid."""


class CatalogConflict(BookingError):
    """A specialty code or a doctor's account link is already taken."""


class RoomNotFound(BookingError):
    """The room does not exist."""


class RoomConflict(BookingError):
    """Another room already uses this code."""


class RoomInUse(BookingError):
    """Doctors see patients in this room, so it can only be closed, not deleted."""


class RoomClosed(BookingError):
    """The room is closed and takes no new doctors."""


class MedicineNotFound(BookingError):
    """The medicine does not exist."""


class MedicineConflict(BookingError):
    """Another medicine already has this name and strength."""


class MedicineUnavailable(BookingError):
    """The clinic no longer keeps this medicine, so it cannot be prescribed."""


class PrescriptionNotFound(BookingError):
    """The visit has no prescription, or the prescription does not exist."""


class PrescriptionNotAllowed(BookingError):
    """Only a finished visit gets a prescription."""


class PrescriptionDispensed(BookingError):
    """The prescription was handed out, so it no longer changes."""


class StockShort(BookingError):
    """The pharmacy lacks some of the medicines; ``lacking`` says which and how many."""

    def __init__(self, message: str, lacking: list[dict[str, object]]) -> None:
        super().__init__(message)
        self.lacking = lacking


class AccountError(Exception):
    """Base class for expected account errors."""


class EmailAlreadyRegistered(AccountError):
    """Another account already uses this email address."""


class InvalidCredentials(AccountError):
    """The email address and password do not match an active account."""


class PatientNotFound(AccountError):
    """The patient does not exist."""


class WrongPassword(AccountError):
    """The current password given to change it is not the account's."""
