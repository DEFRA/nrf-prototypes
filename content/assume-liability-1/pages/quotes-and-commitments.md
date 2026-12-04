---
# Every quote and commitment the user has, in one table
# (app/views/assume-liability-1/quotes-and-commitments.html), most recently
# updated first. Opened from the home page's "View all" link, or from one of
# its boxes to show just the ones it counts: then the heading is that box's
# label (pages/manage-levy.md) and `viewAll` links to them all.
type: custom
serviceName: Manage the nature restoration levy
text:
  viewAll: View all quotes and commitments
  columns:
    reference: NRL reference
    site: Development
    stage: Stage
    date: Last updated
    status: Status
  # PLACEHOLDER: the Stage column. `granted` is a commitment whose planning
  # permission has been granted.
  stages:
    quote: Quote
    commitment: Commitment
    granted: Planning permission granted
  # The Status column's tag for a quote or a commitment waiting for
  # planning permission (colours in records.yaml). Once planning permission
  # is granted, the tag is the assuming liability status from records.yaml.
  statuses:
    active: Active
    expiring: Expires soon
    expired: Expired
    withdrawn: To be cancelled
    cancelled: Cancelled
  # When a box's list has nothing in it
  empty: You do not have any of these.
---

# Your quotes and commitments
