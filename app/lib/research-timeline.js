/**
 * The dates of the user research story, from the quote to assuming
 * liability, so every journey tells the same one. Assuming liability
 * happens today: its pages stamp today on signatures, payments and status
 * changes. Everything before it is in the past:
 *
 *   quote                3 months before the request to use
 *   request to use       REQUEST_DAYS ago: the commitment certificate is
 *                        issued that day (nrf-request-to-use-1-1 hooks)
 *   planning application APPLICATION_DAYS ago, with the certificate
 *   planning decision    today, and the assume liability email
 *
 * "Three months later" (nrf-quote-7-1 hooks, threeMonthsLater) flips from
 * the quote to the request to use; "What happens next" (assume-liability-1
 * hooks, permissionEmail) from the application to the decision.
 */

// The planning application goes in 8 weeks before the decision
const APPLICATION_DAYS = 56
// The participant requests to use the levy a few days before that
const REQUEST_DAYS = APPLICATION_DAYS + 4
// The quote comes this many months before the request to use
const QUOTE_MONTHS = 3

function startOfToday() {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return today
}

function daysBefore(date, days) {
  const earlier = new Date(date)
  earlier.setDate(earlier.getDate() - days)
  return earlier
}

// The same day of the month some months earlier, or that month's last day
// when it is shorter
function monthsBefore(date, months) {
  const earlier = new Date(date)
  earlier.setDate(1)
  earlier.setMonth(earlier.getMonth() - months)
  const lastDay = new Date(
    earlier.getFullYear(),
    earlier.getMonth() + 1,
    0
  ).getDate()
  earlier.setDate(Math.min(date.getDate(), lastDay))
  return earlier
}

// The day the participant requests to use the levy and gets their
// commitment certificate
function requestDay() {
  return daysBefore(startOfToday(), REQUEST_DAYS)
}

// The day the participant got their quote
function quoteDay() {
  return monthsBefore(requestDay(), QUOTE_MONTHS)
}

module.exports = {
  APPLICATION_DAYS,
  REQUEST_DAYS,
  QUOTE_MONTHS,
  daysBefore,
  monthsBefore,
  requestDay,
  quoteDay
}
