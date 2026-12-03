---
# Asked once Granted is chosen, after the description
# (app/views/lpa-manage-1/decision-commencement.html). Yes reveals the
# date's day, month and year boxes under it, labelled `dateLabel`. The
# date shows on the check answers page and in the record's planning
# details.
type: radios
caption: '{{ decisionRecord }}'
options:
  - label: 'Yes'
    value: 'yes'
  - label: 'No'
    value: 'no'
errors:
  required: Select yes if there is a commencement date for this development
  dateRequired: Enter the commencement date
  dateInvalid: Commencement date must be a real date
button: Continue
text:
  dateLabel: Enter commencement date
  dateHint: For example, 27 3 2027
---

# Is there a commencement date set for this development?
