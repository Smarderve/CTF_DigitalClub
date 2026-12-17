import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../../api/client";
import type { AdminEvent, EventWritePayload } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { AccessDenied, FieldError, PageShell, TopBar } from "../../components/Layout";
import { errorMessage, eventStateLabels, fromDateTimeLocal, toDateTimeLocal } from "../../format";

const editableStates = ["DRAFT", "PUBLISHED", "REGISTRATION_OPEN", "REGISTRATION_CLOSED"];

export default function AdminEventFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { session } = useAuth();
  const canConfigure = Boolean(session?.permissions.includes("event.configure"));

  const [existing, setExisting] = useState<AdminEvent | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [timezone, setTimezone] = useState("Africa/Dar_es_Salaam");
  const [registrationOpensAt, setRegistrationOpensAt] = useState("");
  const [registrationClosesAt, setRegistrationClosesAt] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [scoreboardFreeze, setScoreboardFreeze] = useState(false);
  const [competitorCapacity, setCompetitorCapacity] = useState("");
  const [guestCapacity, setGuestCapacity] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [force, setForce] = useState(false);
  const [reason, setReason] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!canConfigure) {
      setDenied(true);
      return;
    }
    if (!isEdit || !id) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    api
      .getAdminEvent(Number(id))
      .then((event) => {
        if (cancelled) return;
        setExisting(event);
        setName(event.name);
        setSlug(event.slug);
        setDescription(event.description);
        setRulesText(event.rules_text);
        setTimezone(event.timezone);
        setRegistrationOpensAt(toDateTimeLocal(event.registration_opens_at));
        setRegistrationClosesAt(toDateTimeLocal(event.registration_closes_at));
        setStartsAt(toDateTimeLocal(event.starts_at));
        setEndsAt(toDateTimeLocal(event.ends_at));
        setScoreboardFreeze(event.scoreboard_freeze_enabled);
        setCompetitorCapacity(event.competitor_capacity === null ? "" : String(event.competitor_capacity));
        setGuestCapacity(event.guest_capacity === null ? "" : String(event.guest_capacity));
        setContactName(event.contact?.name ?? "");
        setContactEmail(event.contact?.email ?? "");
        setContactPhone(event.contact?.phone ?? "");
        setContactNote(event.contact?.note ?? "");
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err, "The event could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canConfigure, id, isEdit]);

  function parseCapacity(value: string): number | null {
    if (value.trim() === "") return null;
    return Number(value);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setErrors({});
    const payload: EventWritePayload = {
      name,
      slug,
      description,
      rules_text: rulesText,
      timezone,
      registration_opens_at: fromDateTimeLocal(registrationOpensAt),
      registration_closes_at: fromDateTimeLocal(registrationClosesAt),
      starts_at: fromDateTimeLocal(startsAt),
      ends_at: fromDateTimeLocal(endsAt),
      scoreboard_freeze_enabled: scoreboardFreeze,
      leadership_contact_name: contactName,
      leadership_contact_email: contactEmail,
      leadership_contact_phone: contactPhone,
      leadership_contact_note: contactNote,
      competitor_capacity: parseCapacity(competitorCapacity),
      guest_capacity: parseCapacity(guestCapacity),
    };
    if (isEdit) {
      payload.force = force;
      if (reason.trim()) payload.reason = reason.trim();
    }
    try {
      const saved = isEdit && id ? await api.updateAdminEvent(Number(id), payload) : await api.createAdminEvent(payload);
      navigate(`/admin/events/${saved.id}`, { replace: true });
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err, "The event could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  const readOnlyState = existing ? !editableStates.includes(existing.state) : false;

  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <AdminNav />
        {denied ? (
          <AccessDenied message="Creating and editing events needs the event.configure permission." />
        ) : (
          <>
            <div className="section-head">
              <div>
                <p className="eyebrow">
                  <Link to="/admin/events">Events</Link> / {isEdit ? "Edit" : "Create"}
                </p>
                <h1>{isEdit ? "Edit event" : "Create event"}</h1>
              </div>
              {existing && (
                <Link className="button button-secondary" to={`/admin/events/${existing.id}`}>
                  Back to event
                </Link>
              )}
            </div>

            {loading && (
              <div className="section-block" role="status">
                <p className="muted">Loading event…</p>
              </div>
            )}
            {loadError && (
              <div className="alert alert-error" role="alert">
                {loadError}
              </div>
            )}
            {!loading && !loadError && readOnlyState && existing && (
              <div className="alert">
                This event is {eventStateLabels[existing.state] ?? existing.state} and can no longer be edited.
              </div>
            )}

            {!loading && !loadError && !readOnlyState && (
              <form className="form-panel form-panel-wide" onSubmit={handleSubmit} noValidate>
                {error && (
                  <div className="alert alert-error" role="alert">
                    {error}
                  </div>
                )}
                {errors.non_field_errors && <FieldError messages={errors.non_field_errors} />}

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="event_name">Name</label>
                    <input
                      id="event_name"
                      required
                      maxLength={150}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={Boolean(errors.name)}
                    />
                    <FieldError messages={errors.name} />
                  </div>
                  <div className="field">
                    <label htmlFor="event_slug">Slug</label>
                    <input
                      id="event_slug"
                      maxLength={80}
                      placeholder="Generated from the name when empty"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      aria-invalid={Boolean(errors.slug)}
                    />
                    <FieldError messages={errors.slug} />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="event_description">Description</label>
                  <textarea
                    id="event_description"
                    rows={4}
                    maxLength={10000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    aria-invalid={Boolean(errors.description)}
                  />
                  <FieldError messages={errors.description} />
                </div>

                <div className="field">
                  <label htmlFor="event_rules">Rules</label>
                  <textarea
                    id="event_rules"
                    rows={4}
                    maxLength={30000}
                    value={rulesText}
                    onChange={(e) => setRulesText(e.target.value)}
                    aria-invalid={Boolean(errors.rules_text)}
                  />
                  <FieldError messages={errors.rules_text} />
                </div>

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="event_timezone">IANA timezone</label>
                    <input
                      id="event_timezone"
                      required
                      maxLength={64}
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      aria-invalid={Boolean(errors.timezone)}
                    />
                    <p className="hint">For example Africa/Dar_es_Salaam.</p>
                    <FieldError messages={errors.timezone} />
                  </div>
                  <div className="field field-check">
                    <span className="label-text">Scoreboard freeze (D-14)</span>
                    <label className="inline-check">
                      <input
                        type="checkbox"
                        checked={scoreboardFreeze}
                        onChange={(e) => setScoreboardFreeze(e.target.checked)}
                      />
                      Hide live leaderboard information without changing event lifecycle
                    </label>
                    <FieldError messages={errors.scoreboard_freeze_enabled} />
                  </div>
                </div>

                <p className="label-line">Registration window (your local time)</p>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="event_registration_opens">Registration opens</label>
                    <input
                      id="event_registration_opens"
                      type="datetime-local"
                      value={registrationOpensAt}
                      onChange={(e) => setRegistrationOpensAt(e.target.value)}
                      aria-invalid={Boolean(errors.registration_opens_at)}
                    />
                    <FieldError messages={errors.registration_opens_at} />
                  </div>
                  <div className="field">
                    <label htmlFor="event_registration_closes">Registration closes</label>
                    <input
                      id="event_registration_closes"
                      type="datetime-local"
                      value={registrationClosesAt}
                      onChange={(e) => setRegistrationClosesAt(e.target.value)}
                      aria-invalid={Boolean(errors.registration_closes_at)}
                    />
                    <FieldError messages={errors.registration_closes_at} />
                  </div>
                </div>

                <p className="label-line">Event dates (your local time)</p>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="event_starts">Event starts</label>
                    <input
                      id="event_starts"
                      type="datetime-local"
                      value={startsAt}
                      onChange={(e) => setStartsAt(e.target.value)}
                      aria-invalid={Boolean(errors.starts_at)}
                    />
                    <FieldError messages={errors.starts_at} />
                  </div>
                  <div className="field">
                    <label htmlFor="event_ends">Event ends</label>
                    <input
                      id="event_ends"
                      type="datetime-local"
                      value={endsAt}
                      onChange={(e) => setEndsAt(e.target.value)}
                      aria-invalid={Boolean(errors.ends_at)}
                    />
                    <FieldError messages={errors.ends_at} />
                  </div>
                </div>
                {isEdit && existing?.state === "PUBLISHED" && (
                  <p className="hint">A published event needs all four dates before it can stay published.</p>
                )}

                <p className="label-line">Event-wide capacity (leave empty for unlimited)</p>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="event_competitor_capacity">Competitor capacity</label>
                    <input
                      id="event_competitor_capacity"
                      type="number"
                      min={0}
                      value={competitorCapacity}
                      onChange={(e) => setCompetitorCapacity(e.target.value)}
                      aria-invalid={Boolean(errors.competitor_capacity)}
                    />
                    {existing && <p className="hint">Currently reserved: {existing.competitor_reserved}</p>}
                    <FieldError messages={errors.competitor_capacity} />
                  </div>
                  <div className="field">
                    <label htmlFor="event_guest_capacity">Guest capacity</label>
                    <input
                      id="event_guest_capacity"
                      type="number"
                      min={0}
                      value={guestCapacity}
                      onChange={(e) => setGuestCapacity(e.target.value)}
                      aria-invalid={Boolean(errors.guest_capacity)}
                    />
                    {existing && <p className="hint">Currently reserved: {existing.guest_reserved}</p>}
                    <FieldError messages={errors.guest_capacity} />
                  </div>
                </div>

                <p className="label-line">Leadership contact for full capacity</p>
                <p className="hint">Shown on the registration page when both Challenger and Guest positions are full.</p>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="leadership_contact_name">Contact name</label>
                    <input
                      id="leadership_contact_name"
                      maxLength={150}
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                    />
                    <FieldError messages={errors.leadership_contact_name} />
                  </div>
                  <div className="field">
                    <label htmlFor="leadership_contact_email">Contact email</label>
                    <input
                      id="leadership_contact_email"
                      type="email"
                      maxLength={254}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                    <FieldError messages={errors.leadership_contact_email} />
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="leadership_contact_phone">Contact phone</label>
                    <input
                      id="leadership_contact_phone"
                      maxLength={50}
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                    />
                    <FieldError messages={errors.leadership_contact_phone} />
                  </div>
                  <div className="field">
                    <label htmlFor="leadership_contact_note">Contact note</label>
                    <input
                      id="leadership_contact_note"
                      maxLength={5000}
                      value={contactNote}
                      onChange={(e) => setContactNote(e.target.value)}
                    />
                    <FieldError messages={errors.leadership_contact_note} />
                  </div>
                </div>

                {isEdit && (
                  <div className="panel panel-subtle">
                    <p className="muted">
                      Lowering a capacity below the reserved count needs a force override and a reason. This is recorded in
                      the audit log.
                    </p>
                    <label className="inline-check">
                      <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
                      Force capacity below reserved slots
                    </label>
                    <div className="field">
                      <label htmlFor="event_change_reason">Change reason (required for forced capacity changes)</label>
                      <input
                        id="event_change_reason"
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        aria-invalid={Boolean(errors.reason)}
                      />
                      <FieldError messages={errors.reason} />
                    </div>
                  </div>
                )}

                <div className="actions">
                  <button className="button" type="submit" disabled={saving}>
                    {saving ? "Saving…" : isEdit ? "Save changes" : "Create draft event"}
                  </button>
                  <Link className="button button-secondary" to={existing ? `/admin/events/${existing.id}` : "/admin/events"}>
                    Cancel
                  </Link>
                </div>
              </form>
            )}
          </>
        )}
      </PageShell>
    </>
  );
}
