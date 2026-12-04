// /privacy and /terms: plain public pages, readable without signing in. Google
// asks for both before an app that connects Google accounts can be published.
//
// FIRST DRAFT, written by the founders and not reviewed by a lawyer. What the
// privacy page says about Google data is taken from the code: server/google/
// (connection.ts, driveFiles.ts, calendar.ts, replies.ts), server/transport/gmail.ts and
// server/documentSorting.ts. Change this page when any of those change.
//
// The contact address is VITE_CONTACT_EMAIL, so it is set in the deployment and
// no address is written in this public repository.

import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PRODUCT_NAME } from '../brand'
import { Logo } from '../components/Logo'
import { usePageTitle } from '../components/ui'
import { SORTING_SENT } from '../lib/sortingFacts'

const UPDATED = 'November 30, 2026'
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
        <Link to="/" aria-label={`${PRODUCT_NAME} home`} className="self-start">
          <Logo width={148} />
        </Link>
        <article className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 text-sm leading-relaxed text-ink sm:p-8">
          <header>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
            <p className="mt-1 text-[13px] text-muted">Last updated {UPDATED}</p>
          </header>
          {children}
        </article>
        <nav aria-label="Legal" className="flex flex-wrap gap-4 text-[13px] text-muted">
          <Link className="underline" to="/">
            Home
          </Link>
          <Link className="underline" to="/privacy">
            Privacy
          </Link>
          <Link className="underline" to="/terms">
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

export function Privacy() {
  return (
    <Page title="Privacy policy">
      <Section title="Who we are">
        <p>
          {PRODUCT_NAME} is a workspace for college counselors. It is in early development and is run by its two founders. It is not yet a registered company. “We” on this page means the founders. To reach us, write to <Contact />.
        </p>
      </Section>

      <Section title="What we keep">
        <ul className={list}>
          <li>Your account: your name, email address and firm. Passwords are handled by our sign-in provider and we never see them.</li>
          <li>What a counselor enters about their students and families: names, contact details, tasks, meetings, notes, college lists, essays and files.</li>
          <li>Messages a counselor approves, and a record of who approved each one and when.</li>
        </ul>
        <p>Each firm’s data is kept apart from every other firm’s and can be read only by the people in that firm.</p>
        <p>
          <strong>How a counselor works.</strong> So the assistant can fit the way you work, {PRODUCT_NAME} counts a little about how you use it. For each student and each day it keeps one of five words (opened, met, messaged, task, file) and a
          count, and nothing else: no page text and no time finer than a day. From your firm’s own records it works out a few habits, such as how often you meet a student and how long a draft waits for you, and from those it may point out
          one thing on Today. This, with anything you type or paste under “How I work”, is visible to you alone: the owner of your firm cannot see it. What you type and paste there, and the habits counted, are given to the AI that drafts
          for you. You can delete what was counted in Settings, How I work, with “Forget this” or “Forget everything”, and clear what you typed there yourself.
        </p>
      </Section>

      <Section title="Google user data">
        <p>A counselor can choose to connect their Google account. We ask only for the permissions below, and each is used only for the feature described.</p>
        <ul className={list}>
          <li>
            <strong>Google Drive, files you choose</strong> (<code>drive.file</code>). You pick files or a folder in Google’s own file picker. {PRODUCT_NAME} can open only what you picked. It copies those files into the student’s documents in {PRODUCT_NAME}, and keeps each file’s Drive id, link and last-changed time so it can show where the file came from. It never changes, moves or deletes anything in your Drive.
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
          <strong>Who else handles it.</strong> Our hosting and database providers store and process data for us. If a firm has automatic filing turned on, our AI provider suggests a folder and a title for each file that is uploaded or imported. {SORTING_SENT} That provider processes it for us for that purpose only. With automatic filing turned off in Settings, nothing from a file is sent to it.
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
          <strong>Disconnecting.</strong> Press “Disconnect” under Google account in Settings. We revoke the permission at Google and delete the stored token. You can also remove {PRODUCT_NAME} at any time from your Google Account’s third-party access page. Files you already imported stay in the firm’s documents until they are deleted there.
        </p>
      </Section>

      <Section title="How we use what we keep">
        <p>Only to run the product for you: to show your data to your firm, to draft follow-up for a counselor to review, and to send the messages a counselor approves. Drafts are written by an AI provider from what the counselor supplied. Nothing is sent to a student or parent without a counselor’s approval.</p>
      </Section>

      <Section title="Keeping and deleting">
        <p>
          We keep a firm’s data while the firm uses {PRODUCT_NAME}. An owner can delete students, files and the firm’s whole caseload in the product. To have your account, your Google connection data or your firm’s data deleted, write to <Contact />. We will do it within 30 days.
        </p>
      </Section>

      <Section title="Students and families">
        <p>Counselors enter information about students, some of whom are under 18, and their parents. The firm decides what to enter and is responsible for having the family’s agreement. Students and parents can ask their counselor, or us, to see, correct or delete what is held about them.</p>
      </Section>

      <Section title="Changes">
        <p>If this policy changes, we will change the date at the top and, for a change that matters, tell the firm’s owner by email.</p>
      </Section>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms of service">
      <Section title="The service">
        <p>
          {PRODUCT_NAME} is a workspace for college counselors, run by its two founders. It is in early development and is not yet a registered company. By creating an account or using {PRODUCT_NAME} you agree to these terms. To reach us, write to <Contact />.
        </p>
      </Section>

      <Section title="An early product">
        <p>{PRODUCT_NAME} is provided as it is, without warranties of any kind. It may change, be unavailable, or lose data. Keep your own copy of anything you cannot afford to lose. It is free during this period.</p>
      </Section>

      <Section title="Your account and your firm’s data">
        <ul className={list}>
          <li>Keep your sign-in to yourself, and tell us if you think someone else has used it.</li>
          <li>Your firm’s data is yours. We use it only to run the product for you, as the privacy policy describes.</li>
          <li>You are responsible for what you enter and for having the right to enter it, including the agreement of the students and parents it is about.</li>
        </ul>
      </Section>

      <Section title="Messages and AI drafts">
        <p>Drafts are written by AI and can be wrong. Nothing is sent until a counselor approves it, and the counselor who approves a message is responsible for it. Send messages only to people who have agreed to hear from you that way, and follow the laws on email and text messages that apply to you.</p>
      </Section>

      <Section title="Connected accounts">
        <p>If you connect a Google account, {PRODUCT_NAME} acts in it only as the privacy policy describes, and you can disconnect at any time in Settings.</p>
      </Section>

      <Section title="What you may not do">
        <p>Do not use {PRODUCT_NAME} to break the law, to send spam, to get at another firm’s data, or to interfere with the service.</p>
      </Section>

      <Section title="Ending">
        <p>You can stop using {PRODUCT_NAME} and ask us to delete your data at any time. We may suspend an account that breaks these terms or puts others at risk.</p>
      </Section>

      <Section title="Liability">
        <p>To the extent the law allows, we are not liable for indirect or consequential loss arising from the use of {PRODUCT_NAME}, and our total liability is limited to what you paid us in the twelve months before the claim.</p>
      </Section>

      <Section title="Changes">
        <p>If these terms change, we will change the date at the top. Continuing to use {PRODUCT_NAME} after a change means you accept it.</p>
      </Section>
    </Page>
  )
}
