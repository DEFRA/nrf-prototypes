---
# Before the planning application reference of a commitment that has
# already expired (app/views/lpa-manage-1/received-before-expiry.html). No
# reveals `rejectWarning` under it, and Continue adds the commitment
# already rejected, with `rejectReason` on its history. {expiry} in the
# error is the date the commitment expired.
type: radios
caption: '{{ commitment.reference }}'
options:
  - label: 'Yes'
    value: 'yes'
  - label: 'No'
    value: 'no'
errors:
  required: Select yes if you received this application before {expiry}
button: Continue
text:
  rejectWarning: This commitment will be rejected because the planning application was received after the commitment expired.
  rejectReason: Planning application received after the commitment expired
---

# Did you receive this application before {{ commitment.expires }}?
