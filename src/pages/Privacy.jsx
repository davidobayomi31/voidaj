// ── Privacy policy, in public ────────────────────────────────────────
// Written from what the code actually does, not from a template. Every
// claim here was checked against the schema in server/db.js and the routes
// in server/index.js — if you change how data is handled, change this page
// in the same commit. Saying something here that the code doesn't do is
// worse than saying nothing.
import { Link } from 'react-router-dom'
import { MIN_AGE } from '../age.js'
import { CONTACT_EMAIL } from '../contact.js'
import { COMPANY } from '../company.js'
import { LegalPage, Section } from '../components/LegalPage.jsx'

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="2 January 2027">
      <p>
        This explains what VOIDAJ collects, who can see it, who else it reaches, and
        what you can do about it. It describes how the service actually behaves today,
        including the parts that are less tidy than we'd like.
      </p>
      <p>
        “VOIDAJ”, “we”, “us” and “our” mean {COMPANY}, a company registered in Nigeria,
        which operates VOIDAJ and is responsible for your information. “You” and “your”
        mean the person using VOIDAJ.
      </p>

      <Section title="What we collect">
        <p>When you create an account:</p>
        <ul>
          <li><strong>Your email address</strong> — to sign you in and send confirmation codes.</li>
          <li><strong>Your name</strong> and the <strong>@handle</strong> you pick. Both are public.</li>
          <li>
            <strong>That you’re {MIN_AGE} or older</strong> — you tick a box at sign-up; we keep only that you confirmed it and when. Accounts made before December 2026 may have a date of birth on file instead.
            Nothing else reads it and it is never shown to anyone.
          </li>
          <li><strong>Your city</strong>, and optionally your area, country and phone number.</li>
          <li><strong>Your password</strong>, stored only as a bcrypt hash. We cannot read it, and nor can anyone who obtains the database.</li>
        </ul>
        <p>As you use VOIDAJ, we store what you make: posts, comments, private messages, group chat messages, jobs and applications, events and RSVPs, communities you join, people you follow or connect with, photos you upload, and your settings.</p>
        <p>
          We also record each sign-in with the time, your IP address and your browser's
          user-agent, so you can see where you're signed in and sign other devices out.
          Those records are deleted after 90 days.
        </p>
        <p>
          <strong>If you ask for the ID checked badge</strong>, you record a short video of
          your face, without sound, looking up, down, left and right, and type your full name.
          A person on the VOIDAJ team watches it to see that you're a real person and, if you
          have a profile photo, that it's you. We don't use face recognition software, we don't
          make a face scan or template, and nothing is sent to any other company to be checked.
          While it waits, the video and the name are stored encrypted and only VOIDAJ
          administrators can view them. <strong>The moment the check is decided, both are
          deleted</strong>; we keep only the kind of check, the date, a reference number, who
          reviewed it, and whether it passed (or why not). They stay stored, encrypted, until
          someone reviews the check. To have them deleted sooner, write to us or delete your
          account. We don't ask for ID documents or your ID
          number. The check is optional, and you can ask us to remove the badge.
        </p>
        <p>
          Before December 2026 this check used a photo of an official ID and a selfie instead.
          Those photos were deleted in the same way.
        </p>
        <p>
          <strong>On a Quick Job paid through VOIDAJ</strong>, we keep a record of what
          happens on it: who hired, accepted, marked it done, confirmed, changed the price,
          reported a problem or cancelled, when, and the internet address and browser it
          came from. The team uses it to decide disputes and to answer a bank if a payment
          is disputed. It is kept for one year, then deleted. Photos you add to a job (of
          the finished work, or as evidence on a problem report) can be seen only by the
          two people on the job and the VOIDAJ team.
        </p>
        <p>
          To stop fraud, we also keep a fingerprint of a saved card (from Paystack, not the
          card number) and a scrambled code made from a payout account number, so we can
          tell when the same card or bank account is used on more than one VOIDAJ account.
          When you add a bank account for payouts, we also keep the legal name you give for
          it and the name your bank has on the account, to check the account is yours. Your
          legal name isn’t shown on your profile; only you and the VOIDAJ team can see it.
          When something looks wrong, such as the same person on both sides of a job, the
          VOIDAJ team is shown a note to look at.
        </p>
      </Section>

      <Section title="Who can see what">
        <p>
          <strong>Most of VOIDAJ is public.</strong> Anyone — including people without an
          account — can read the feed, profiles, posts and their comments, communities,
          events, jobs and the directory of people offering work. Treat anything you post
          as readable by anyone.
        </p>
        <p>
          <strong>Your job record is public too</strong>, as counts only: how many paid jobs
          you’ve done, no-shows, and as someone who hires, how many jobs you paid and how
          many on time, payments still owed, late cancellations and payments disputed with a
          bank. Reviews from a job show only once both people have left one, or after a week.
        </p>
        <p><strong>Only you and the people involved</strong> can see private messages, group chats, your notifications, your job applications and the offers you make, and your own data export.</p>
        <p><strong>Only you</strong> can see your email address, phone number, date of birth and sign-in history. Administrators of VOIDAJ can also see your email, phone and city in order to run the service.</p>
      </Section>

      <Section title="Your location">
        <p>
          You choose what other people see, in Settings → Privacy. The default is
          <strong> city only</strong>:
        </p>
        <ul>
          <li><strong>Show my area</strong> — your city and your area appear on your profile.</li>
          <li><strong>City only</strong> — your city appears; your area is withheld.</li>
          <li><strong>Hidden</strong> — neither appears, and your country is withheld too.</li>
        </ul>
        <p>
          <strong>Be aware of what this setting does not cover.</strong> It controls your
          profile, not the things you post. A post or a status carries the city it was
          posted in. A job or a business listing shows the area you entered on it, and an
          event shows its venue — to everyone, whatever your profile setting says. If you
          don't want a place associated with you, don't put it in the content.
        </p>
        <p>VOIDAJ never asks your browser or phone for your location. Everything above comes from what you typed.</p>
      </Section>

      <Section title="Who else your data reaches">
        <p>We don't sell your data and we never will. These are the companies involved in running VOIDAJ, and what each one gets:</p>
        <ul>
          <li><strong>Vercel</strong> — hosts the site and runs Vercel Web Analytics, a simple visitor counter (see below). Sees the usual request information, including your IP address.</li>
          <li><strong>Supabase</strong> — hosts the database, so everything above is stored there, and holds uploaded images.</li>
          <li><strong>Resend</strong> — sends confirmation emails. Receives your email address, your first name and the code. We send no marketing email of any kind.</li>
          <li><strong>Paystack</strong> — only if you pay for or get paid for a Quick Job through VOIDAJ. Paystack takes your card details directly; we never see or store your card number, only a token Paystack gives us to charge the card when a job you hired for is done, plus its type, last four digits, expiry and the fingerprint described above. If you get paid, we send Paystack your name, bank and account number so it can pay you, and keep the bank name, the name on the account and its last four digits.</li>
          <li><strong>Stripe</strong> — only if you pay for or get paid for a Quick Job in Canadian or US dollars. We give Stripe your email address. You enter your card, bank and identity details on Stripe’s own pages, so we never see them. We keep your card’s type, last four digits, expiry, country and a fingerprint of it, and, if you get paid, the bank’s name and last four digits when Stripe gives them to us.</li>
          <li><strong>LiveKit</strong> — only if you go into a live room. It carries the sound and video between the people in the room, and gets your name, your VOIDAJ account number and your IP address. We don't record rooms.</li>
          <li><strong>Google or Apple</strong> — only if you choose to sign in with them. They tell us an account identifier, your email and your name (and Google, a profile photo). We don't send them anything about what you do on VOIDAJ.</li>
          <li><strong>Google Fonts</strong> and <strong>OpenFreeMap</strong> — serve the typeface and the map tiles on My City. Like anything your browser loads, they see your IP address.</li>
        </ul>
        <p>
          <strong>We count visits, and nothing more.</strong> VOIDAJ uses Vercel Web
          Analytics to see how many people visit, which pages they open, which site
          sent them (for example Instagram), and roughly what country and kind of device
          they use. It sets no cookies, doesn't identify you, and doesn't follow you to
          other sites. There is no Google Analytics, no advertising pixels, no session
          recording and no other third-party trackers. We don't build a profile of you.
        </p>
        <p>
          VOIDAJ has an AI companion feature. <strong>It is switched off</strong>, and no
          content is being sent to any AI provider. If we turn it on, we will say so here
          first and explain what it sends.
        </p>
      </Section>

      <Section title="Photos and uploads">
        <p>
          Images you upload — profile photos, covers, event and community pictures,
          business logos, listing photos — are stored in public cloud storage. The web
          address of each is a long random string that isn't published or guessable, but
          it is <strong>not password-protected</strong>: anyone who has the link can open
          the image, and that stays true even after you delete the post or your account.
          Please don't upload anything you would be upset to see outside VOIDAJ.
        </p>
      </Section>

      <Section id="cookies" title="Cookies">
        <p>VOIDAJ’s cookies are all for signing in. There are no advertising or tracking cookies, which is why there is no cookie banner.</p>
        <ul>
          <li><strong>is_token</strong> — keeps you signed in for 30 days. Not readable by scripts.</li>
          <li><strong>vj_oauth_state</strong> — a ten-minute security check during Google or Apple sign-in, deleted as soon as you come back.</li>
          <li><strong>voidaj_last_signin</strong> — which button you signed in with last (email, Google or Apple), so it can be marked “Last used”. Kept for a year.</li>
          <li><strong>voidaj_admin2</strong> — VOIDAJ’s own admins only: remembers a device that has confirmed the emailed admin code.</li>
        </ul>
        <p>Your browser also stores small preferences locally: the theme you picked (light, dark or system), whether you closed the adverts panel, and — briefly, while you sign up — that you ticked the age box and the invite code you entered, which are cleared once your account exists.</p>
      </Section>

      <Section id="rights" title="What you can do">
        <ul>
          <li><strong>See and change it</strong> — your profile and settings are editable at any time.</li>
          <li><strong>Control who sees you</strong> — Settings → Privacy sets your location visibility and who may message you. Settings → Profile can keep you out of the people-for-hire directory.</li>
          <li><strong>Take a copy</strong> — Settings → Data gives you everything we hold, as a file.</li>
          <li><strong>Block someone</strong> — from their profile. They can't message you and you won't see their posts.</li>
          <li><strong>Pause or delete your account</strong> — Settings → Data. A paused account is hidden until you sign in again.</li>
        </ul>
      </Section>

      <Section title="What deleting your account actually does">
        <p>We'd rather tell you precisely than say “we delete everything”, because we don't.</p>
        <p>Your account is hidden straight away and kept for up to 30 days in case you change your mind: signing in brings it back. You can also choose to delete it at once. When it's deleted:</p>
        <p><strong>Removed completely:</strong> your email, password, any linked Google or Apple account, your name, handle, biography, phone number, date of birth, location, photos, interests, skills, settings, and your private messages — including the copy held by the person you were talking to. Your memberships, connections, votes and sign-in history go too.</p>
        <p><strong>Kept:</strong> your comments, which stay in the threads they belong to, credited to “Former member”. Your posts are taken down for everyone. This is so other people's conversations don't fall apart. Communities you owned pass to another member rather than closing.</p>
        <p><strong>Also kept:</strong> images you uploaded remain in storage and reachable by their direct link, as described above. The record of paid jobs you were on is kept for a year, as described above, and a note the team made about possible fraud stays with them. If the team has limited what your account can do, we keep a scrambled copy of your email address until that ends, so the limit isn’t escaped by starting again.</p>
        <p><strong>Things you delete one by one:</strong> posts, comments, communities, business pages and extra profiles are hidden straight away and wait in Settings → Data for up to 30 days, so you can get them back or clear them sooner. Something that has been reported is kept, hidden, until the report has been looked at.</p>
        <p>While you’re on a paid job that isn’t finished or paid, you can’t delete your account: finish it, cancel it, or wait for the team to decide a problem report first. Photos you added to jobs are deleted with your account.</p>
        <p>If you want a comment removed as well, delete it before you delete your account, or write to us and we'll do it.</p>
      </Section>

      <Section title="How your data is protected">
        <p>Passwords are hashed with bcrypt and never stored in a readable form. Sign-in cookies can't be read by scripts in your browser. Traffic to the site and to the database is encrypted. Confirmation codes are stored only as a hash and expire after 30 minutes.</p>
        <p>No service can promise it will never be breached. If something happens that affects you, we will tell you rather than hope you don't notice.</p>
      </Section>

      <Section title={`Under ${MIN_AGE}s`}>
        <p>VOIDAJ is not for people under {MIN_AGE}. Everyone confirms they’re {MIN_AGE} or older when they sign up. If you believe someone under {MIN_AGE} has an account, tell us and we will close it.</p>
      </Section>

      <Section title="Changes to this policy">
        <p>If we change how we handle your data, we will update this page and say so in the app. The date at the top shows when it last changed.</p>
      </Section>

      <Section title="Asking us anything">
        <p>
          To see what we hold, correct it, delete it, or complain, write to{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and we'll reply.
        </p>
        <p>The rules for using VOIDAJ are in the <Link to="/terms">Terms of use</Link>.</p>
      </Section>
    </LegalPage>
  )
}
