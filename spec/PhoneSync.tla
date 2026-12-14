---------------------------- MODULE PhoneSync ----------------------------
(* brook 11-27: the phone page (iPhone/iPad) must show what the Mac has, and must not move while brook reads.
   Rules (each is a TLC property below):
     R1 Converges  When brook stays on the page, the page ends up showing the hub's latest session
                   (messages and status such as busy) - no force-quit needed.
     R2 ViewStill  While brook reads higher up, new lines never move the view.
   The environment may do the bad things iOS and networks do: freeze the page (backgrounding), drop a
   read mid-flight, leave the event stream open but silent (zombie). Faults are bounded so "eventually" is
   meaningful.
   Guards are the design choices that keep the rules; switch one off (a cfg) and TLC prints the sequence
   of events that breaks a rule. Code: plugins/remote/web/remote-relay-web.ts (relay link), plugins/remote/web/core/js/{02-stream,08-sessions,15-shell-ui,
   09c-chat-lines,22-send}.ts, plugins/remote/hub/remote-hub.ts. *)
EXTENDS Naturals

CONSTANTS
  MaxChange,      \* how many changes the Mac makes (new message or status flip)
  MaxFault,       \* how many faults the environment may inject
  GuardTimeout,   \* a read that does not answer is given up and sent again
  GuardFresh,     \* coming back to the page always starts a fresh read (never waits on the old one)
  GuardWatchdog,  \* a stream silent past its pings is reopened
  GuardOwnClose,  \* closing a link stops its own reconnects (a late reconnect of the old link cannot take the new link's socket)
  GuardScroll     \* follow comes from the scroll position (any scroll, touch or momentum), not the touch window

VARIABLES
  hubCur, hubBusy,      \* the hub's session: cursor (bumps on every change) and its status
  shown, shownBusy,     \* what the page shows
  req,                  \* the page's one read per session: "none" | "flying" | "lost" (will never answer)
  queued,               \* a nudge came while a read was in flight: read again after it
  unseen,               \* the hub has a change it has not nudged the page about yet
  stream,               \* the event stream: "up" | "zombie" (open, silent) | "down" | "stolen" (the replaced link's late
                        \* reconnect took the socket: the page's link never comes online, nothing reaches it)
  visible,              \* the page is running (not frozen by iOS)
  faults,
  reading, atBottom, follow   \* brook scrolled up to read; the view is at the end; the page follows the end

vars == <<hubCur, hubBusy, shown, shownBusy, req, queued, unseen, stream, visible, faults, reading, atBottom, follow>>

Init ==
  /\ hubCur = 0 /\ hubBusy = FALSE /\ shown = 0 /\ shownBusy = FALSE
  /\ req = "none" /\ queued = FALSE /\ unseen = FALSE
  /\ stream = "up" /\ visible = TRUE /\ faults = 0
  /\ reading = FALSE /\ atBottom = TRUE /\ follow = TRUE

\* 08-sessions.ts sync(): one read per session; a second call while one is in flight only queues.
StartOrQueue ==
  IF req = "none" THEN (req' = "flying" /\ queued' = queued) ELSE (queued' = TRUE /\ UNCHANGED req)
\* A fresh read: drop the old one, whatever state it is in.
Fresh == req' = "flying" /\ queued' = FALSE

---------------------------------------------------------------------------
\* The Mac: a new message line or a status flip. A following view moves to the end.
MacChange ==
  /\ hubCur < MaxChange
  /\ hubCur' = hubCur + 1 /\ hubBusy' \in BOOLEAN /\ unseen' = TRUE
  /\ atBottom' = (atBottom \/ (visible /\ follow))
  /\ UNCHANGED <<shown, shownBusy, req, queued, stream, visible, faults, reading, follow>>

\* The hub writes the "cursor" nudge. A live page handles it; a zombie stream swallows it.
Nudge ==
  /\ unseen /\ stream = "up" /\ visible
  /\ unseen' = FALSE /\ StartOrQueue
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, stream, visible, faults, reading, atBottom, follow>>
NudgeLost ==
  /\ unseen /\ stream = "zombie"
  /\ unseen' = FALSE
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, stream, visible, faults, reading, atBottom, follow>>

\* The read answers with the hub's state now; a queued nudge reads again.
Respond ==
  /\ req = "flying" /\ visible
  /\ shown' = hubCur /\ shownBusy' = hubBusy
  /\ req' = (IF queued THEN "flying" ELSE "none") /\ queued' = FALSE
  /\ UNCHANGED <<hubCur, hubBusy, unseen, stream, visible, faults, reading, atBottom, follow>>

---------------------------------------------------------------------------
\* Faults (bounded).
Freeze ==   \* iOS backgrounds the page: a read in flight may be lost, the stream may die or go silent
  /\ visible /\ faults < MaxFault
  /\ visible' = FALSE /\ faults' = faults + 1
  /\ req' \in IF req = "flying" THEN {"flying", "lost"} ELSE {req}
  /\ stream' \in {"up", "zombie", "down"}
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, queued, unseen, reading, atBottom, follow>>
Hang ==     \* a read never answers (network change mid-request)
  /\ req = "flying" /\ faults < MaxFault
  /\ req' = "lost" /\ faults' = faults + 1
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, queued, unseen, stream, visible, reading, atBottom, follow>>
GoSilent == \* the stream stays open but carries nothing
  /\ stream = "up" /\ faults < MaxFault
  /\ stream' = "zombie" /\ faults' = faults + 1
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, unseen, visible, reading, atBottom, follow>>

---------------------------------------------------------------------------
\* The page's recovery paths.
\* 15-shell-ui.ts visibilitychange: today reconnects only a stream it knows is dead, and the sync it
\* starts waits behind a read in flight. GuardFresh: always reopen unless proven live, always read fresh.
Wake ==
  /\ ~visible /\ visible' = TRUE
  /\ IF GuardFresh
       THEN (stream' = "up" /\ Fresh)
       ELSE IF stream = "down" THEN (stream' = "up" /\ StartOrQueue) ELSE UNCHANGED <<stream, req, queued>>
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, unseen, faults, reading, atBottom, follow>>
\* Resume (brook 11-30, back from WeChat): Wake reopens the link while the old link's frozen socket is still dying. Its
\* onclose lands after the new link exists and schedules a reconnect. Without GuardOwnClose that reconnect takes the
\* shared socket ("stolen"); with it, the closed link stays closed. Weak fairness: the late onclose always arrives.
LateClose ==
  /\ visible /\ stream = "up" /\ faults < MaxFault /\ ~GuardOwnClose
  /\ stream' = "stolen" /\ faults' = faults + 1
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, unseen, visible, reading, atBottom, follow>>
\* A stolen link swallows nudges and its reads fail ("Mac is not connected"); only a reload or another Wake helps.
NudgeStolen ==
  /\ unseen /\ stream = "stolen"
  /\ unseen' = FALSE
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, stream, visible, faults, reading, atBottom, follow>>
ReadStolen ==
  /\ req = "flying" /\ stream = "stolen" /\ visible
  /\ req' = "none" /\ queued' = FALSE
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, unseen, stream, visible, faults, reading, atBottom, follow>>
\* EventSource reopens a stream that errored; onopen syncs (02-stream.ts).
Reconnect ==
  /\ visible /\ stream = "down"
  /\ stream' = "up" /\ (IF GuardFresh THEN Fresh ELSE StartOrQueue)
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, unseen, visible, faults, reading, atBottom, follow>>
Timeout ==
  /\ GuardTimeout /\ visible /\ req = "lost"
  /\ Fresh
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, unseen, stream, visible, faults, reading, atBottom, follow>>
Watchdog ==
  /\ GuardWatchdog /\ visible /\ stream = "zombie"
  /\ stream' = "up" /\ Fresh
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, unseen, visible, faults, reading, atBottom, follow>>

---------------------------------------------------------------------------
\* brook scrolls. Today (09c/22-send.ts) follow turns off only if the scroll event lands inside the touch
\* window; an iOS momentum scroll can land after it, leaving follow on (inferred cause of the creep).
ScrollUp ==
  /\ visible
  /\ reading' = TRUE /\ atBottom' = FALSE
  /\ follow' \in IF GuardScroll THEN {FALSE} ELSE {FALSE, follow}
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, unseen, stream, visible, faults>>
ToBottom ==
  /\ visible /\ reading
  /\ reading' = FALSE /\ atBottom' = TRUE /\ follow' = TRUE
  /\ UNCHANGED <<hubCur, hubBusy, shown, shownBusy, req, queued, unseen, stream, visible, faults>>

Next ==
  \/ MacChange \/ Nudge \/ NudgeLost \/ Respond
  \/ Freeze \/ Hang \/ GoSilent
  \/ LateClose \/ NudgeStolen \/ ReadStolen
  \/ Wake \/ Reconnect \/ Timeout \/ Watchdog
  \/ ScrollUp \/ ToBottom

\* Phone-side steps and brook coming back are fair; the Mac and the faults are not.
Spec == Init /\ [][Next]_vars
  /\ WF_vars(Nudge) /\ WF_vars(NudgeLost) /\ WF_vars(Respond) /\ WF_vars(Wake) /\ WF_vars(Reconnect)
  /\ WF_vars(Timeout) /\ WF_vars(Watchdog) /\ WF_vars(NudgeStolen) /\ WF_vars(ReadStolen)

---------------------------------------------------------------------------
TypeInv ==
  /\ hubCur \in 0..MaxChange /\ shown \in 0..MaxChange /\ hubBusy \in BOOLEAN /\ shownBusy \in BOOLEAN
  /\ req \in {"none", "flying", "lost"} /\ queued \in BOOLEAN /\ unseen \in BOOLEAN
  /\ stream \in {"up", "zombie", "down", "stolen"} /\ visible \in BOOLEAN /\ faults \in 0..MaxFault
  /\ reading \in BOOLEAN /\ atBottom \in BOOLEAN /\ follow \in BOOLEAN

NoTimeTravel == shown <= hubCur

\* R1: the page ends up showing the hub's latest messages and status, with no restart.
Synced == shown = hubCur /\ shownBusy = hubBusy
Converges == <>[]Synced
\* R1 after resume: every return to the page (after a freeze) is followed by the page catching up.
ResumeConverges == visible ~> Synced

\* R2: while brook reads higher up, the view is never moved to the end for him.
ViewStill == reading => ~atBottom
=============================================================================
