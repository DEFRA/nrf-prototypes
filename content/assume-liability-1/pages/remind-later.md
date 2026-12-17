---
# PLACEHOLDER copy (app/views/assume-liability-1/remind-later.html). "No,
# remind me to do this later" leads here. "On a specific date" reveals a
# date input (its label, hint and errors are `date` under `text:`; the date
# is checked in app/lib/assume-liability-1/hooks.js). Continue returns to the
# home page with `text.confirmation` in a success banner: {date} is the
# reminder's date and {reference} the commitment's NRL reference.
type: radios
options:
  - label: In 6 months
    value: 6-months
  - label: In 1 year
    value: 1-year
  - label: In 2 years
    value: 2-years
  - label: On a specific date
    value: date
errors:
  required: Select when you want to be reminded
button: Continue
text:
  date:
    label: Date
    hint: For example, 27 3 2027
    errors:
      required: Enter the date you want to be reminded
      invalid: The date you want to be reminded must be a real date
      past: The date you want to be reminded must be in the future
  confirmation: We will email you on {date} to remind you to assume liability for {reference}.
---

# When do you want to be reminded?
