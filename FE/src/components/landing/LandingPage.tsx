"use client";

import Link from "next/link";
import {
  ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Camera, Check, ChevronDown,
  Film, GraduationCap, Image, Layers, MessageSquare, ScanLine, ShieldCheck,
  Sparkles, Tv, Video,
} from "lucide-react";
import { WorkspaceIllustration } from "./WorkspaceIllustration";
import styles from "./landing.module.css";

const navigation = [
  ["How It Works", "#how-it-works"],
  ["Features", "#features"],
  ["Supported Media", "#media-types"],
  ["FAQ", "#faq"],
];

const workflow = [
  { icon: Camera, title: "Upload or Paste Screenshots", text: "Start with a single screenshot or drop in a batch. MediaMind keeps the original, so you can always go back to what caught your eye." },
  { icon: ScanLine, title: "AI Vision & Metadata Match", text: "MediaMind reads visual clues and looks up possible matches. If a title is uncertain, you can inspect the original and confirm or correct the match." },
  { icon: Layers, title: "Direct Links & RAG Chat", text: "Follow available links, track what you want to watch or read, and ask questions about what you’ve already saved." },
];

const mediaTypes = [
  { icon: BookOpen, label: "Books", detail: "Authors & editions" },
  { icon: Film, label: "Movies", detail: "Titles & release years" },
  { icon: Tv, label: "TV Shows", detail: "Series & seasons" },
  { icon: Video, label: "YouTube & Video", detail: "Channels & links" },
  { icon: GraduationCap, label: "Courses", detail: "Platforms & topics" },
  { icon: Layers, label: "Podcasts & Docs", detail: "Episodes & subjects" },
];

const features = [
  { icon: ShieldCheck, title: "Private by design", text: "Your screenshots, library entries, and notes belong to your account." },
  { icon: Image, title: "Keep the original", text: "Review what you actually saved. Crops and library edits never overwrite the original screenshot." },
  { icon: MessageSquare, title: "Ask Library", text: "Ask about your own collection in plain language and follow the answer back to its sources." },
];

const questions = [
  { q: "Can I use MediaMind without creating an account or logging in?", a: "You can explore the site without an account. Sign in to upload screenshots and access your private library and notes." },
  { q: "What screenshot formats are supported?", a: "MediaMind accepts PNG, JPEG, WebP, AVIF, HEIC, GIF, and BMP. Upload one image or drop several into the workspace at once." },
  { q: "What happens if the AI is uncertain about a screenshot?", a: "Uncertain matches go to Needs Review. You can inspect the original, choose a candidate, or correct it yourself." },
  { q: "Can I inspect the original screenshot later?", a: "Yes. Open Sources or choose Inspect Screenshot on a library entry with source evidence to see the original." },
];

interface LandingPageProps {
  onSignIn: () => void;
  onSignUp: () => void;
}

export function LandingPage({ onSignIn, onSignUp }: LandingPageProps) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.wrap + " " + styles.headerInner}>
          <Link href="/" className={styles.brand}><span><BookOpen aria-hidden="true" /></span> MediaMind</Link>
          <nav aria-label="Landing page" className={styles.nav}>
            {navigation.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
          </nav>
          <div className={styles.headerActions}>
            <button type="button" onClick={onSignIn} className={styles.signIn}>Sign In</button>
            <button type="button" onClick={onSignUp} className={styles.primary}>Get Started Free <ArrowUpRight aria-hidden="true" /></button>
          </div>
        </div>
      </header>

      <main>
        <section className={styles.wrap + " " + styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.pill}><Sparkles aria-hidden="true" /> YOUR PERSONAL MEDIA WORKSPACE</p>
            <h1>Never forget a book, movie, or video you saved.</h1>
            <p className={styles.intro}>Turn the screenshots in your camera roll into a private library of things you actually want to read, watch, and come back to.</p>
            <div className={styles.heroActions}>
              <button type="button" onClick={onSignUp} className={styles.primary}>Create Your Free Account <ArrowUpRight aria-hidden="true" /></button>
              <a href="#how-it-works" className={styles.secondary}>See how it works <ArrowDown aria-hidden="true" /></a>
            </div>
            <p className={styles.heroNote}><ShieldCheck aria-hidden="true" /> Private by design. Your originals stay intact.</p>
          </div>
          <WorkspaceIllustration />
        </section>

        <section id="media-types" aria-labelledby="media-heading" className={styles.media}>
          <div className={styles.wrap}>
            <h2 id="media-heading" className={styles.mediaHeading}>One home for all your recommendations.</h2>
            <ul className={styles.mediaGrid}>
              {mediaTypes.map(({ icon: Icon, label, detail }) => (
                <li key={label}><Icon aria-hidden="true" /><div><strong>{label}</strong><small>{detail}</small></div></li>
              ))}
            </ul>
          </div>
        </section>

        <section id="how-it-works" className={styles.wrap + " " + styles.section}>
          <div className={styles.sectionLead}>
            <p className={styles.eyebrow}>01 / THE WORKFLOW</p>
            <h2>From camera roll to collection.</h2>
            <p>Save what sparked your curiosity. MediaMind helps sort it out, and you have the final say.</p>
          </div>
          <ol className={styles.workflow}>
            {workflow.map(({ icon: Icon, title, text }, index) => (
              <li key={title}>
                <div className={styles.stepTop}><span><Icon aria-hidden="true" /></span><small>0{index + 1}</small></div>
                <h3>{title}</h3><p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className={styles.features}>
          <div className={styles.wrap + " " + styles.featureGrid}>
            <div>
              <p className={styles.eyebrow}>02 / BUILT FOR KEEPING</p>
              <h2>A library that remembers why you saved it.</h2>
              <ul className={styles.featureList}>
                {features.map(({ icon: Icon, title, text }) => (
                  <li key={title}>
                    <span><Icon aria-hidden="true" /></span>
                    <div><h3>{title}</h3><p>{text}</p></div>
                  </li>
                ))}
              </ul>
            </div>
            <figure className={styles.askSample}>
              <figcaption><Sparkles aria-hidden="true" /> ASK LIBRARY <span>Example conversation</span></figcaption>
              <blockquote>“What did I save about paying closer attention?”</blockquote>
              <div className={styles.askAnswer}>
                <p>You saved <strong>A Field Guide to Wonder</strong>, a book about noticing more in everyday life.</p>
                <span><BookOpen aria-hidden="true" /> Source: A Field Guide to Wonder</span>
              </div>
              <p className={styles.askNote}><Check aria-hidden="true" /> Answers point back to saved items.</p>
            </figure>
          </div>
        </section>

        <section id="faq" className={styles.wrap + " " + styles.section + " " + styles.faq}>
          <div className={styles.sectionLead}>
            <p className={styles.eyebrow}>03 / THE DETAILS</p>
            <h2>A few things to know.</h2>
          </div>
          <div>
            {questions.map(({ q, a }) => (
              <details key={q}><summary>{q}<ChevronDown aria-hidden="true" /></summary><p>{a}</p></details>
            ))}
          </div>
        </section>

        <section className={styles.wrap + " " + styles.ctaWrap}>
          <div className={styles.cta}>
            <div><p className={styles.eyebrow}>MAKE IT YOURS</p><h2>Give your screenshots a second life.</h2></div>
            <div className={styles.ctaActions}>
              <button type="button" onClick={onSignUp} className={styles.primary}>Get Started Free <ArrowRight aria-hidden="true" /></button>
              <button type="button" onClick={onSignIn} className={styles.signIn}>Sign In to Existing Account</button>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.wrap + " " + styles.footer}>
        <Link href="/" className={styles.brand}><span><BookOpen aria-hidden="true" /></span> MediaMind</Link>
        <p>A private workspace for everything worth saving.</p>
        <Link href="/about">About MediaMind <ArrowUpRight aria-hidden="true" /></Link>
      </footer>
    </div>
  );
}
