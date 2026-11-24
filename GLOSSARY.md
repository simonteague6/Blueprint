# Blueprint

Blueprint preserves a learner's learning direction and self-reported knowledge.

## Language

**Career direction**:
The learner's broad, long-term aspiration for the kind of work or career they want. It may include multiple interests or uncertainty and provides optional context for their goals and learning roadmap.

**Goal**:
An intended outcome that gives the learner's efforts purpose, whether exploring interests or pursuing a career direction. Goals follow SMART—specific, measurable, achievable, relevant, and time-bound—and are not day-to-day to-do items.

**Target timeframe**:
The brief free-text statement of when the learner intends a goal to be reached, one of its five SMART components. It is never a structured date, and goals are never placed in periods.
_Avoid_: Target date

**Commitment**:
A course, project, or other substantial effort the learner has chosen to undertake, optionally connected to one or more goals. An option merely being considered is not yet a commitment.
_Avoid_: Learning activity, supporting activity

**Resource**:
Material or an idea the learner saves for consideration or use, identified by a URL, a title, or both. Saving a resource does not imply an evaluation or a commitment to use it.

**Resource evaluation**:
A dated assessment of a resource's current suitability for the learner, distinguishing inspected material from material not inspected. Its recommendation does not commit the learner to using the resource.

**Commitment state**:
Where a chosen effort stands: planned (not started), active (currently working on it), paused (stopped with intent to return), completed (finished the intended scope), or dropped (no longer intending to finish).

**Started date**:
The learner-recorded date a commitment first became active. State changes never alter it, and it may be backfilled for work that began before Blueprint.

**Finished date**:
The learner-recorded date a commitment was completed or dropped. Reopening the commitment clears it; the date never survives into an unfinished state.

**Commitment type**:
The kind of effort a commitment is: university course, course, certification, reading, video, practice, or project. Only university courses carry degree-planning details; the other types help the learner and agent scan and filter.
_Avoid_: Other

**Credits**:
An optional university-course credit count. Unrecorded credits are unknown, not zero; a recorded zero is an explicit value.

**University credits total**:
The sum of recorded credits for the university courses in a university period, with a separate count of courses whose credits are unknown. Dropped courses count out, overlapping placements count each course once, and an unknown count is never treated as zero.
_Avoid_: Credit estimate

**Commitment scope**:
The part of a course or other resource the learner intends to complete, such as selected chapters or modules. A commitment is completed when its scope is finished, not necessarily the whole resource.

**Resume note**:
One optional short note on a commitment recording where the learner left off, so they can pick it back up. A new note replaces the old one; it is not a history, task list, or notebook.
_Avoid_: Progress note, next action, to-do

**Workload**:
An optional rough rating of how much of the learner's time and effort a commitment takes: light, medium, or heavy. It is the learner's own judgement, not a count of hours or credits, and it belongs to the commitment, not to a period.
_Avoid_: Capacity, difficulty, hours per week

**Period**:
A named stretch of time the learner defines, with a start and end date, such as a semester, a break, a quarter, or a month. Periods hold commitments, not goals. Periods may overlap, so a month can sit alongside the semester that contains it. There is only one kind of period: a semester is simply a period the learner named that way and placed university courses in. Blueprint imposes no calendar; a learner may define no periods at all.
_Avoid_: Semester or term as the general word, time block

**University period**:
A period the learner marks as part of their university plan. The mark changes only what its read derives: the credit total for the university courses placed in it and the count of those whose credits are unrecorded. Its dates, name, and placements work like any other period.
_Avoid_: Semester

**Placement**:
The learner's choice of when to work on a commitment, expressed by putting it in one or more periods. Placement is optional: a commitment with no period has no decided timing, and there is no catch-all "later" period.
_Avoid_: Scheduling, enrollment, backlog, firm or provisional placement

**Not-yet-started notice**:
The passive signal that a planned commitment sits unstarted in a period containing today. It never changes anything; starting the commitment, moving its placement, or changing its state clears it.

**Ended-period leftover**:
The passive signal that a commitment still unfinished (planned, active, or paused) sits in a period that has ended. Completing, dropping, or moving the placement clears it; starting alone does not.

**Topic**:
A topic is a subject the learner can describe knowledge about, such as Python, decorators, CI/CD, or GitHub Actions. Topics form a hierarchy: each topic has at most one parent and may include more specific subtopics.
_Avoid_: Main topic as a separate category

**Lazy topic creation**:
Topics are added only when needed to record the learner's proficiency or when the learner explicitly requests them. Adding a topic does not automatically add its possible subtopics.
_Avoid_: Lazy loading

**Topic outline**:
The whole Topic tree in one read: every Topic with its parent link, proficiency, and Revision, plus the commitments linked to it, covered by a single Read token.

**Proficiency**:
Proficiency is an optional, self-reported rating of ability with a topic: none, beginner, intermediate, advanced, or expert. It does not describe active study, and ratings for related topics do not automatically determine it.
_Avoid_: Broad level, mastery, different rating scales for broad and specific topics

**None**:
None means the learner explicitly reports no proficiency with a topic. It differs from beginner proficiency and an unreported rating.
_Avoid_: Not familiar

**Beginner**:
The learner knows some basics and needs guidance beyond simple examples.

**Intermediate**:
The learner handles common uses independently but has gaps beyond routine situations.

**Advanced**:
The learner understands the topic broadly and well, handles less routine situations, and can reason about trade-offs.

**Expert**:
The learner has deep, nuanced understanding and can reason through complex or unfamiliar situations. Expert proficiency does not mean knowing everything.

**Unreported proficiency**:
Proficiency is unreported when the learner has not provided a rating for a topic. Unreported is not a proficiency level.
_Avoid_: Unknown proficiency, none

**Read token**:
The freshness evidence returned with every read, covering exactly the records shown, at the versions shown. A write that changes, deletes, or links existing content must present tokens that still match; when they do not, the write is refused and the content must be read again. A read token is evidence of a fresh read, never of consent, and it does not travel to a different dataset.
_Avoid_: Session, permission, approval

**Revision**:
A record's own version counter. Anything a read of that record would show changing—its own fields or its links, in either direction—ticks it; that tick is what makes older read tokens stop matching.
_Avoid_: Global version number

**Dataset**:
The learner's one local Blueprint database, carrying its own identity. Read tokens belong to their dataset and cannot be reused against another one.
_Avoid_: Account, workspace, sync target

**Backup**:
A complete, consistent copy of the whole dataset that Blueprint can produce at any time without being stopped, verified before it is called a backup, and restorable as-is. It travels with the dataset's identity, so putting it back keeps the same dataset.
_Avoid_: Export, archive, checkpoint

**Restore**:
Putting a backup back as the entire dataset, replacing what is there now. A restore first preserves what it replaces as a new backup, never leaves the dataset half-replaced, and never merges.
_Avoid_: Import, sync, merge

**Agent surface**:
One of the two parallel, self-contained ways an AI agent works with Blueprint on the learner's behalf: the MCP server, or the companion skill driving the command-line interface. Each is complete on its own; the learner picks one, and the human-facing interface is separate.
_Avoid_: Layering the skill on top of the server

**Companion skill**:
The thin skill installed in an agent's skills directory to make the agent aware of Blueprint and route it to the agent manual. It is a router with its own orientation, valuable in itself, not the manual.
_Avoid_: Skill-as-manual

**Agent manual**:
The complete behavioral rules for representing a learner in Blueprint—consent before changes, coarse-then-deep retrieval, no proficiency inferred from project mentions, no interruptions in unrelated sessions. Generated and printed by the installed command-line interface, so it always matches the shipped version.
_Avoid_: SKILL.md body, static instructions

**Onboarding**:
The first-conversation pattern in which a learner and their agent fill the dataset together—career direction, commitments, proficiency, resources, then goals—each agreed area saved through ordinary writes. Onboarding is taught, not stored: Blueprint tracks no onboarding state, and quitting early is the learner's business.
_Avoid_: Onboarding mode, setup wizard
