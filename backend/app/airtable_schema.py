"""The shape of the Airtable base, in one place.

Two things read this file: `setup_airtable.py`, which creates the tables through
Airtable's Metadata API, and `store.py`, which reads and writes them. Keeping the
definition in a single module is what stops the two from drifting — a renamed
field is a one-line change rather than a bug you find in production.

Notes on the modelling choices:

  * Foreign keys are plain text fields holding the linked record's id
    (``recXXXXXXXXXXXXXX``), not Airtable "link to another record" fields.
    Link fields are pleasant in the Airtable UI but they must be created in
    dependency order, they return arrays, and they make every write a two-step
    dance. Text ids query cleanly with ``filterByFormula`` and behave the same
    way a foreign key does everywhere else.

  * The first field in each table is its primary field. Airtable will not let a
    primary field be long text or a number, and it cannot be deleted later, so
    each table leads with a short text column that is genuinely identifying.

  * JSON-shaped values (a paper's topics, an artifact's payload) are stored as
    JSON text in a long-text field. Airtable has no native JSON type, and the
    store layer serialises on the way in and parses on the way out.
"""
from __future__ import annotations

# Table names. These are the strings used in API paths, so changing one here
# means renaming the table in Airtable too.
USERS = "Users"
ORGS = "Orgs"
LEDGER = "Ledger"
PROJECTS = "Projects"
PAPERS = "Papers"
ARTIFACTS = "Artifacts"


def _text(name: str) -> dict:
    return {"name": name, "type": "singleLineText"}


def _long_text(name: str) -> dict:
    return {"name": name, "type": "multilineText"}


def _int(name: str) -> dict:
    return {"name": name, "type": "number", "options": {"precision": 0}}


def _decimal(name: str, precision: int = 6) -> dict:
    return {"name": name, "type": "number", "options": {"precision": precision}}


def _checkbox(name: str) -> dict:
    return {
        "name": name,
        "type": "checkbox",
        "options": {"icon": "check", "color": "greenBright"},
    }


def _timestamp(name: str) -> dict:
    return {
        "name": name,
        "type": "dateTime",
        "options": {
            "dateFormat": {"name": "iso"},
            "timeFormat": {"name": "24hour"},
            "timeZone": "utc",
        },
    }


# Ordered: the first field of each table becomes its primary field.
TABLES: list[dict] = [
    {
        "name": USERS,
        "description": "Accounts. One record per person who can log in.",
        "fields": [
            _text("email"),
            _text("password_hash"),
            _text("name"),
            _text("plan"),
            _int("credits"),
            # Set when the user belongs to a Lab. Their spend then draws on the
            # org's shared pool instead of this record's `credits`.
            _text("org_id"),
            _text("org_role"),          # "owner" | "member"
            _timestamp("created_at"),
        ],
    },
    {
        "name": ORGS,
        "description": "A lab: several seats drawing on one shared credit pool.",
        "fields": [
            _text("name"),
            _text("owner_user_id"),
            _text("plan"),
            _int("credits"),
            _int("seats"),
            _timestamp("created_at"),
        ],
    },
    {
        "name": LEDGER,
        "description": "Every credit movement, so balances are auditable.",
        "fields": [
            _text("reason"),
            _text("user_id"),
            # Set for spend on a Lab plan, so an org's usage can be totalled
            # without joining through the membership of every seat.
            _text("org_id"),
            _int("delta"),
            _int("balance_after"),
            _text("detail"),
            # What the metered actions actually consumed. Without these there is
            # no way to check after the fact that a charge was correct, or to
            # see which step is eating the margin.
            _int("input_tokens"),
            _int("output_tokens"),
            _decimal("usd_cost"),
            _text("model"),
            _timestamp("created_at"),
        ],
    },
    {
        "name": PROJECTS,
        "description": "A research question being worked. Owns papers and artifacts.",
        "fields": [
            _text("title"),
            _text("user_id"),
            _long_text("question"),
            _timestamp("created_at"),
        ],
    },
    {
        "name": PAPERS,
        "description": "The corpus ingested into a project.",
        "fields": [
            _text("title"),
            _text("project_id"),
            _text("external_id"),
            _text("doi"),
            _long_text("authors"),
            _int("year"),
            _text("source"),
            _long_text("url"),
            _long_text("abstract"),
            _long_text("topics"),  # JSON array
            # Quality signals. The gap map needs these to tell a genuinely quiet
            # region apart from a merely recent one, and the user needs them to
            # decide whether to trust a void at all.
            _text("venue"),
            _int("citation_count"),
            _checkbox("is_retracted"),
            _checkbox("is_open_access"),
            _text("pmcid"),
            _long_text("also_in"),           # JSON array of sources that had it
            # Open-access full text, and the sections worth reading twice.
            # Abstracts advertise; Limitations and Future Work confess.
            _long_text("full_text"),
            _long_text("sections"),          # JSON object keyed by section name
            _text("fulltext_source"),
            _timestamp("created_at"),
        ],
    },
    {
        "name": ARTIFACTS,
        "description": "Produced artifacts: gap map, hypotheses, experiment, draft.",
        "fields": [
            _text("kind"),
            _text("project_id"),
            _long_text("payload"),  # JSON object
            _timestamp("created_at"),
        ],
    },
]

TABLE_NAMES: list[str] = [t["name"] for t in TABLES]
