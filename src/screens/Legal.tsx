// /privacy and /terms: plain public pages, readable without signing in. Google
// asks for both before an app that connects Google accounts can be published.
//
// DRAFT, written by the founders and not reviewed by a lawyer; both pages say
// so at the top. What they say is taken from the code: server/google/
// (connection.ts, driveFiles.ts, calendar.ts, replies.ts, docs.ts), server/essays/ (doc.ts,
// plan.ts, build.ts, stories.ts, reviews.ts), server/agent/essayMode.ts, server/transport/gmail.ts,
// server/documentSorting.ts, server/dispatch.ts and server/consentRules.ts (texts
// need consent, the stop list, quiet hours: true once TEXT_CONSENT=required is
// set, which docs/DEPLOY.md requires before the allowlist is lifted), server/log.ts,
// server/rateLimit.ts, server/earlyAccess.ts (the early access form), the export and the deletions. Change this page when any of
// those change. A <Blank> is something only the founders or a lawyer can fill in.
//
// The contact address is VITE_CONTACT_EMAIL, so it is set in the deployment and
// no address is written in this public repository.

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PRODUCT_NAME } from '../brand'
import { Logo } from '../components/Logo'
import { usePageTitle } from '../components/ui'
import { SORTING_SENT } from '../lib/sortingFacts'

const UPDATED = 'December 12, 2026'
const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim()

function Contact() {
  return CONTACT ? (
    <a className="font-medium text-accent underline" href={`mailto:${CONTACT}`}>
      {CONTACT}
    </a>
  ) : (
    <span>the founders, at the address you were given when you were invited</span>
  )
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title)
  return (
    <main className="min-h-full bg-canvas px-4 py-10 sm:px-6">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <Link to="/" aria-label={`${PRODUCT_NAME} home`} className="self-start pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          <Logo width={148} />
        </Link>
        <article className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 text-sm leading-relaxed text-ink sm:p-8">
          <header>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
            <p className="mt-1 text-[13px] text-muted">Last updated {UPDATED}. Effective {UPDATED}.</p>
            <p className="mt-2 text-[13px] font-medium text-warn">Draft: not yet reviewed by a lawyer.</p>
          </header>
          {children}
        </article>
        <nav aria-label="Legal" className="flex flex-wrap gap-4 text-[13px] text-muted">
          <Link className="inline-flex min-h-8 items-center underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" to="/">
            Home
          </Link>
          <Link className="inline-flex min-h-8 items-center underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" to="/privacy">
            Privacy
          </Link>
          <Link className="inline-flex min-h-8 items-center underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" to="/terms">
            Terms
          </Link>
        </nav>
      </div>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold text-heading">{title}</h2>
      {children}
    </section>
  )
}

const list = 'flex list-disc flex-col gap-1.5 pl-5'

/** Something only the founders or a lawyer can fill in. Shown as it is, so nothing is made up. */
function Blank({ children }: { children: ReactNode }) {
  return <span className="rounded-sm bg-accent-soft px-1 text-ink">[To be filled in: {children}]</span>
}

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <Section title="Who we are">
        <p>
          {PRODUCT_NAME} is a workspace for college counselors. It is in early development and is run by its two founders. <Blank>Legal name and postal address of the company that operates {PRODUCT_NAME}</Blank>. “We” on this page means the founders. To reach us, write to <Contact />.
        </p>
      </Section>

      <Section title="What we keep">
        <ul className={list}>
          <li>Your account: your name, email address and firm. Passwords are handled by our sign-in provider and we never see them.</li>
          <li>What a counselor enters about their students and families: names, contact details, tasks, meetings and their notes, college lists, essays, files and parent updates.</li>
          <li>
            Essays: the text of each essay and dated copies of it as it changes; comments and suggested edits on it, who made each one and who accepted, rejected or resolved it; the essay’s chat between the student and the firm; each essay’s plan page and the summary, goal and checklist built from it; the student’s stories; which essays and stories are linked to each other; and, for an essay written in a Google Doc, which doc belongs to which essay, the address it was shared with, and when {PRODUCT_NAME} last read it.
          </li>
          <li>Messages a counselor approves, whether each was sent, and a record of who approved each one and when.</li>
          <li>Whether a student or parent agreed to get texts: who agreed, on what day, to which wording, and who recorded it; and the firm’s list of numbers and addresses that asked not to be contacted.</li>
          <li>An Activity record of what was done in the firm and by whom. Members cannot change or delete it.</li>
          <li>
            Technical records our server keeps to run and protect the service: for each request, which part of the service was asked, whether it worked, how long it took, and which firm and account asked. These records never hold a name, an address, a phone number, a message, notes or
            anything a counselor typed. Counts used to slow down repeated requests are kept as one-way fingerprints, not as addresses.
          </li>
        </ul>
        <p>Each firm’s data is kept apart from every other firm’s and can be read only by the people in that firm. Some things are narrower still: a file the firm marks for its owner only, and each counselor’s own assistant conversations and “How I work”.</p>
        <p>
          <strong>How a counselor works.</strong> So the assistant can fit the way you work, {PRODUCT_NAME} counts a little about how you use it. For each student and each day it keeps one of five words (opened, met, messaged, task, file) and a
          count, and nothing else: no page text and no time finer than a day. From your firm’s own records it works out a few habits, such as how often you meet a student and how long a draft waits for you, and from those it may point out
          one thing on Today. This, with anything you type or paste under “How I work”, is visible to you alone: the owner of your firm cannot see it. What you type and paste there, and the habits counted, are given to the AI that drafts
          for you. You can delete what was counted in Settings, How I work, with “Forget this” or “Forget everything”, and clear what you typed there yourself.
        </p>
      </Section>

      <Section title="If you ask for early access">
        <p>
          The early access form on our home page asks for your name, your work email, the name of your practice and how many counselors work there, and we keep exactly those, with the time you sent them. We use them only to reply to you about early access. They are kept in our own database at Supabase, apart from every
          firm’s data, where only our server can write them and only the two founders read them, and a copy is emailed from one founder’s Gmail to the founders’ own inbox at Google. They are not given to the AI, added to any firm, or used for anything else. To have them deleted from both places, write to <Contact />.
        </p>
      </Section>

      <Section title="Who handles it for us">
        <ul className={list}>
          <li>
            <strong>Supabase</strong> keeps the database, the sign-ins and the stored files.
          </li>
          <li>
            <strong>Vercel</strong> runs the website and our server, and holds the technical records described above.
          </li>
          <li>
            <strong>Anthropic</strong> is our AI provider. It writes the drafts a counselor reviews. <Blank>Confirm, from Anthropic’s commercial terms in force, that it does not use what we send to train its models, and say how long it keeps it</Blank>.
          </li>
          <li>
            <strong>Google</strong>, only for a counselor who connects their Google account, as the next section describes.
          </li>
          <li>
            <strong>Zoom</strong>, only for a counselor who connects their own Zoom account, as the section after Google describes. This is off until Zoom is turned on for Platinum.
          </li>
          <li>
            <strong>Groq</strong> turns meeting recordings into text, only when meeting recording is turned on, as the section on meeting recordings describes. <Blank>Confirm, from Groq’s terms in force, that it does not use the audio to train its models, and say how long it keeps it</Blank>.
          </li>
        </ul>
      </Section>

      <Section title="What is sent to the AI">
        <p>
          To draft follow-up after a meeting, a reminder, a weekly text or a parent update, the AI is sent the records that draft needs: the meeting’s notes (or, once a meeting’s transcript is ready, that transcript’s text), the student’s name, class, school, grades and scores, tasks, dates and colleges, the parent’s name and language, and the counselor’s own words from “How I work”. When a counselor asks the
          assistant something, it is sent the question and the records it looks up to answer, which can include any of these. To suggest ideas and notes for an essay’s plan, to build a summary and a checklist from the plan, to check the draft against the plan, and to answer a counselor’s questions about an essay, the AI is sent the essay’s text, its prompt, its plan page, the student’s stories and other essays, and the meeting notes and profile they draw on. The AI never writes essay text: it suggests and checks, and nothing it says is put into an essay. To file an uploaded file, when automatic filing is on: {SORTING_SENT} Replies from families are never sent to the AI. A student’s password, a sign-in link, a Google token and a Zoom token never are.
        </p>
      </Section>

      <Section title="Google user data">
        <p>A counselor can choose to connect their Google account. We ask only for the permissions below, and each is used only for the feature described.</p>
        <ul className={list}>
          <li>
            <strong>Google Drive, files you choose</strong> (<code>drive.file</code>). You pick files or a folder in Google’s own file picker. {PRODUCT_NAME} can open only what you picked. It copies those files into the student’s documents in {PRODUCT_NAME}, and keeps each file’s Drive id, link and last-changed time so it can show where the file came from. Apart from the essay docs described next, it never changes, moves or deletes anything in your Drive.
          </li>
          <li>
            <strong>Essays as Google Docs</strong>, with the same permission, only where {PRODUCT_NAME} has turned this on. An essay is then a Google Doc in the counselor’s own Google Drive, which {PRODUCT_NAME} makes there. {PRODUCT_NAME} reads and writes that doc on the counselor’s behalf, through that counselor’s own connection: it writes what the counselor types in {PRODUCT_NAME}’s editor, and the comments and suggested edits they choose to send, and it reads what anyone writes in the doc. It keeps a dated copy of the doc’s text in {PRODUCT_NAME}. When the counselor shares the essay with a student, it shares the doc with the Google address the counselor gives, and asks Google not to email anyone; stopping takes that access away. A doc it made that could not be used is moved to the trash. It never writes anything the AI produced into a doc.
          </li>
          <li>
            <strong>Gmail, send only</strong> (<code>gmail.send</code>). When you approve a message whose channel is email, {PRODUCT_NAME} sends it from your Gmail address. With this permission alone it cannot read, search or delete your mail, and it sends nothing you have not approved.
          </li>
          <li>
            <strong>Gmail, replies to what {PRODUCT_NAME} sent</strong> (<code>gmail.readonly</code>). This is off unless you press “Show replies” in Settings. Google’s permission would let an app view all of your email; Google offers no narrower one that returns a message’s text. {PRODUCT_NAME} uses it for one thing: it opens the conversations it started, using the id Gmail gave when it sent each email, to find what the student or parent wrote back. It does not list, search or browse your mailbox, and it reads no other conversation. From a reply it stores the sender’s name and address, the text, the time, and how many files were attached. The files are not downloaded. The reply is shown to the members of your firm, in that person’s thread. It is not sent to our AI provider. {PRODUCT_NAME} never changes, labels or deletes anything in your mailbox. You can stop it at any time with “Stop showing replies”; replies already shown stay until the student or the firm is deleted.
          </li>
          <li>
            <strong>Google Calendar, your own events</strong> (<code>calendar.events.owned</code>). {PRODUCT_NAME} reads the events on your primary calendar to show them beside your meetings, and adds, updates or removes the events it created for meetings you schedule. It never adds guests and never sends invitations. Events read from your calendar are shown on screen and are not stored.
          </li>
        </ul>
        <p>
          <strong>How it is stored.</strong> To stay connected, we store your Google address and a refresh token. The token is encrypted and can be read only by our server. Files you import are stored with the rest of the firm’s documents.
        </p>
        <p>
          <strong>Filing files.</strong> If a firm has automatic filing turned on, our AI provider suggests a folder and a title for each file that is uploaded or imported. {SORTING_SENT} With automatic filing turned off in Settings, nothing from a file is sent to it.
        </p>
        <p>
          <strong>What we never do.</strong> We do not sell Google user data. We do not use it for advertising. We do not use it to develop, improve or train generalized AI or machine learning models. No person on our side reads it, unless you ask us to for support, it is needed for security, or the law requires it.
        </p>
        <p>
          {PRODUCT_NAME}’s use and transfer of information received from Google APIs adheres to the{' '}
          <a className="font-medium text-accent underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
        <p>
          <strong>Disconnecting.</strong> Press “Disconnect” under Google account in Settings. We revoke the permission at Google and delete the stored token. Leaving a firm, being removed from it, deleting your account and deleting the firm do the same. You can also remove {PRODUCT_NAME} at any time from your Google Account’s third-party access page. Files you already imported stay in the firm’s documents until they are deleted there. Essay docs stay in your Google Drive, and {PRODUCT_NAME} shows its last copy of each, read only.
        </p>
      </Section>

      <Section title="Zoom">
        <p>
          <Blank>Draft, for review before Zoom is turned on for anyone but the people building Platinum.</Blank> A counselor can connect their own Zoom account from Settings. {PRODUCT_NAME} uses that connection to create, change and delete meetings on that account. It does not send Zoom invitations. The only thing kept from a meeting is its join link. To stay connected we store a refresh token and the permissions that were granted. The token is encrypted and can be read only by our server. We do not store a Zoom address or anything else from the account. Pressing Disconnect revokes the permission at Zoom and deletes the token. Leaving a firm, being removed from it, deleting an account and deleting the firm do the same.
        </p>
      </Section>

      <Section title="Meeting recordings and transcripts">
        <p>
          <Blank>Draft, for review before meeting recording is turned on for anyone but the people building Platinum.</Blank> A counselor can record a meeting in {PRODUCT_NAME}, in their browser, or add a recording or a transcript file afterwards; a counselor who connects Zoom can
          also have the meeting’s Zoom cloud recording fetched. A meeting is recorded, and a recording transcribed, only for a student whose family’s consent to recording the firm has recorded (who recorded it, on what day, and whether it was written, verbal or by email), and never for a family that asked not to be recorded. A transcript file is kept only when that consent is on record or the counselor confirms they have it. Recording can start by itself when a meeting begins, only if the counselor turned that on, after a 5-second countdown they can cancel. The audio is sent to Groq, which turns it into text, with a short list of the names and colleges it may hear; nothing else is sent with it. The audio is deleted as soon as its transcript is saved; if transcribing fails, it is kept for 24 hours so the counselor can try again, then deleted. The transcript is kept with the meeting, read only by the people in the firm, included in “Download my data”, and deleted with the meeting, the student or the firm, or by the counselor who made it or the firm’s owner. Students and parents do not see transcripts in {PRODUCT_NAME}. Once a transcript is ready it is sent to the AI by itself, to draft the meeting’s follow-ups and to list what was agreed; the drafts wait for a counselor’s approval, and what was agreed is kept with the transcript for the firm’s counselors only. The AI assistant can also read transcripts when a counselor asks it.
        </p>
      </Section>

      <Section title="How we use what we keep">
        <p>
          Only to run the product for you: to show your data to your firm, to draft follow-up for a counselor to review, and to send the messages a counselor approves. Drafts are written by an AI provider from what the counselor supplied. Nothing is sent to a student or parent without a counselor’s approval,
          except reminders from rules the firm’s owner chose to send automatically. Texts go only to people whose agreement the firm has recorded, never to a number on the firm’s stop list, and never between 9 PM and 9 AM in the firm’s time zone.
        </p>
      </Section>

      <Section title="Seeing, correcting, taking and deleting your data">
        <ul className={list}>
          <li>Anyone in a firm can see and correct its records in the product.</li>
          <li>“Download my data” in Settings, Data gives one file with everything the firm keeps, its files included, and your own “How I work”. “Download this student’s data” on a student’s Profile does the same for one student.</li>
          <li>An owner can delete a student, with everything about them and their files. An owner who is the firm’s last member can delete the firm and everything in it.</li>
          <li>You can leave a firm, and delete your account, in Settings. Deleting your account disconnects Google, Zoom and your phone and deletes your assistant conversations and “How I work”. What you approved keeps your name in the firm’s record.</li>
          <li>Or write to <Contact />, and we will do any of these within 30 days.</li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep a firm’s data while the firm uses {PRODUCT_NAME}, until a person deletes it in the product or asks us to. Nothing is deleted by age on its own. What is deleted leaves the live database and file storage at once; our database provider’s backups may hold it for <Blank>the backup period of the plan in use</Blank> before it is gone from them too.
        </p>
      </Section>

      <Section title="Students and families">
        <p>
          Counselors enter information about students, most of whom are under 18, and their parents. The firm decides what to enter and is responsible for having the family’s agreement. A student must be at least 13 and in 9th grade or above, with a parent or guardian’s knowledge, to have their own sign-in; a younger student is reached
          through their counselor or a link the counselor shares. For a student still in high school, a parent or guardian’s agreement to texts is recorded as well as the student’s own. Students and parents can ask their counselor, or us, to see, correct or delete what is held about them.
        </p>
      </Section>

      <Section title="Do Not Track">
        <p>{PRODUCT_NAME} does not follow you across other websites, shows no advertising and uses no tracking cookies, so it treats every visitor the same whether or not their browser sends a Do Not Track signal.</p>
      </Section>

      <Section title="Changes">
        <p>If this policy changes, we will change the date at the top and, for a change that matters, tell each firm’s owner by email before it takes effect.</p>
      </Section>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms of service">
      <Section title="The service">
        <p>
          {PRODUCT_NAME} is a workspace for college counselors, run by its two founders. <Blank>Legal name and postal address of the company that operates {PRODUCT_NAME}</Blank>. By creating an account or using {PRODUCT_NAME} you agree to these terms. To reach us, write to <Contact />.
        </p>
      </Section>

      <Section title="An early product">
        <p>{PRODUCT_NAME} is provided as it is, without warranties of any kind. It may change, be unavailable, or lose data. Keep your own copy of anything you cannot afford to lose: “Download my data” in Settings makes one. It is free during this period.</p>
      </Section>

      <Section title="Your account and your firm’s data">
        <ul className={list}>
          <li>Keep your sign-in to yourself, and tell us if you think someone else has used it.</li>
          <li>Your firm’s data is yours. We use it only to run the product for you, as the privacy policy describes.</li>
          <li>You are responsible for what you enter and for having the right to enter it.</li>
        </ul>
      </Section>

      <Section title="Families’ agreement">
        <p>
          The firm is responsible for having the agreement of the students and parents it enters, and for their agreement before it contacts them: by email, and by text in particular. Record a person’s agreement to texts in {PRODUCT_NAME} before texting them, put a number or an address on the stop list as soon as its owner asks
          not to be contacted, and follow the laws on email and text messages that apply to you.
        </p>
      </Section>

      <Section title="Messages and AI drafts">
        <p>
          Drafts are written by AI and can be wrong. Read each one before you approve it. Nothing is sent until a counselor approves it, except reminders from rules the firm’s owner chose to send automatically, and the counselor who approves a message, or the owner who turned those reminders on, is responsible for it.
        </p>
      </Section>

      <Section title="Essays">
        <p>
          {PRODUCT_NAME} helps a counselor plan a student’s essay and give feedback on it. Its AI reads the essay to suggest and to check the draft against the plan; it never writes essay text. It does not write essays for students to submit, and you may not use it to do so.
        </p>
      </Section>

      <Section title="Connected accounts">
        <p>If you connect a Google account, {PRODUCT_NAME} acts in it only as the privacy policy describes, and you can disconnect at any time in Settings.</p>
      </Section>

      <Section title="What you may not do">
        <p>Do not use {PRODUCT_NAME} to break the law, to send spam, to get at another firm’s data, or to interfere with the service.</p>
      </Section>

      <Section title="Ending">
        <p>You can stop using {PRODUCT_NAME} at any time, and delete your account or your firm in Settings, or ask us to. We may suspend an account that breaks these terms or puts others at risk.</p>
      </Section>

      <Section title="Liability">
        <p>To the extent the law allows, we are not liable for indirect or consequential loss arising from the use of {PRODUCT_NAME}, and our total liability is limited to what you paid us in the twelve months before the claim.</p>
      </Section>

      <Section title="Changes">
        <p>If these terms change, we will change the date at the top and, for a change that matters, tell each firm’s owner by email before it takes effect. Continuing to use {PRODUCT_NAME} after a change means you accept it.</p>
      </Section>
    </Page>
  )
}
