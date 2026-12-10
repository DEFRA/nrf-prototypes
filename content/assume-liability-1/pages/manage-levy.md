---
# The account's home (app/views/assume-liability-1/manage-levy.html): the
# heading with the Get a new quote button beside it, then a box for each
# group of the user's quotes and commitments, from records.yaml: how many
# there are, a link to the list of just them (pages/quotes-and-commitments.md)
# and a caption saying what to do. Then a link to the list of them all.
type: custom
serviceName: Manage the nature restoration levy
text:
  # The green button beside the heading
  newQuote:
    text: Get a new quote
    href: /nrf-quote-7-1/planning-type
  # PLACEHOLDER: the boxes, in this order. Each one's label is a link to the
  # list of just those, and is that list's heading. Which box counts what
  # is in app/lib/assume-liability-1/hooks.js (groupOf):
  #   quotes       every quote
  #   commitments  commitments waiting for planning permission (expiring
  #                soon too, and any the council has withdrawn, to be
  #                cancelled)
  #   assume       planning permission granted: the user is the lead
  #                developer and has not started assuming liability
  #   progress     planning permission granted, assuming liability under
  #                way: signatures or payment details needed, or ready to
  #                submit
  #   liable       liability assumed, ready for payment
  #   closed       commitments that have expired or been cancelled
  cards:
    quotes:
      label: Quotes
      caption: Turn these quotes into requests to use the nature restoration levy.
    commitments:
      label: Commitments for planning applications
      caption: You can save these commitments as a PDF or print them to submit with your planning applications. You can also withdraw submitted commitments too.
      # Only while the council has withdrawn one of them and it needs
      # cancelling (`tagWhen` is the status it waits for)
      tag: To do
      tagColour: yellow
      tagWhen: withdrawn
    assume:
      label: Commitments ready to assume liability
      caption: Planning permission has been granted, you can assume liability for these commitments before you commence your development.
      # A tag in the box's top right corner, shown while the box has
      # something in it. Any box can have one; `tagColour` is a govuk-tag
      # colour (grey, green, turquoise, blue, light-blue, purple, pink, red,
      # orange, yellow), or leave it out for the standard blue.
      tag: To do
      tagColour: yellow
    progress:
      label: Commitments with assuming liability in progress
      caption: Add signatures and payment details.
    liable:
      label: Commitments ready for payment
      caption: Liability has been assumed and an invoice has been sent.
    closed:
      label: Previous commitments
      caption: View commitments that have been paid, expired or cancelled.
  # Under the boxes, opening the list of them all
  viewAll: View all quotes and commitments
---

# Manage the nature restoration levy
