// The form's one error, shown where `field` is: { field, text } from RsvpPage.
export default function FieldError({ error, field }) {
  return error?.field === field ? <div className="rsvp-error" role="alert">{error.text}</div> : null;
}
