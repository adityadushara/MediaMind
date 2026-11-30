import { ArrowUpRight, BookOpen, Check, Film, Image as ImageIcon, ScanLine, Sparkles, Video } from "lucide-react";
import styles from "./landing.module.css";

export function WorkspaceIllustration() {
  return (
    <figure className={styles.illustration}>
      <div className={styles.stage} aria-hidden="true">
        <div className={styles.stageLabel}><span /> THE CAPTURE DESK</div>
        <span className={styles.stageIndex}>FIG. 01</span>
        <div className={styles.capture}>
          <div className={styles.captureTop}><ImageIcon /> Screenshot</div>
          <div className={styles.cover}>
            <svg viewBox="0 0 160 136" fill="none" focusable="false">
              <defs>
                <linearGradient id="capture-sky" x2="110" y2="136" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#e9a977" />
                  <stop offset="1" stopColor="#f4cea0" />
                </linearGradient>
              </defs>
              <path fill="url(#capture-sky)" d="M0 0h160v136H0z" />
              <circle cx="102" cy="52" r="25" fill="#fff1c2" />
              <path fill="#b86158" d="M0 90c42 8 63-31 113-8 16 8 31 11 47 9v45H0z" />
              <path fill="#744660" d="M0 105c30-24 63-20 100 5 19 13 39 10 60 1v25H0z" />
              <path fill="#332846" d="M0 122c36 5 66-17 99-14 18 2 34 15 61 14v14H0z" />
              <path stroke="#fff5e7" strokeWidth="1.5" d="M12 32v-9h9m118 0h9v9M12 105v9h9m118 0h9v-9" />
            </svg>
          </div>
          <span className={styles.captureFile}>IMG_2408.PNG</span>
        </div>
        <div className={styles.mockLibrary}>
          <div className={styles.mockChrome}>
            <span><i /><i /><i /></span>
            <span>MEDIAMIND / WORKSPACE</span>
          </div>
          <div className={styles.mockContent}>
            <div className={styles.mockTitle}>
              <div><small>YOUR COLLECTION</small><strong>My Library</strong></div>
              <span className={styles.mockSpark}><Sparkles /></span>
            </div>
            <div className={styles.mockRow}>
              <span className={styles.movie}><Film /></span>
              <div><strong>The Desert Archive</strong><small>Movie · 2024</small></div>
              <ArrowUpRight />
            </div>
            <div className={styles.mockRow}>
              <span className={styles.book}><BookOpen /></span>
              <div><strong>A Field Guide to Wonder</strong><small>Book · 2023</small></div>
              <ArrowUpRight />
            </div>
            <div className={styles.mockRow}>
              <span className={styles.video}><Video /></span>
              <div><strong>Notes on Looking</strong><small>Video · 2025</small></div>
              <ArrowUpRight />
            </div>
          </div>
        </div>
        <div className={styles.scan}><ScanLine /><span>Source preserved</span><Check /></div>
      </div>
      <figcaption className={styles.figcaption}>
        <span>01 / SCREENSHOT TO LIBRARY</span><span>Illustrative example</span>
      </figcaption>
    </figure>
  );
}
