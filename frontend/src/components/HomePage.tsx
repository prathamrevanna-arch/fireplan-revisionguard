import { useState } from "react";
import "./home.css";

interface HomePageProps {
  onGetStarted: () => void;
  onTrySample: () => void;
}

function SafeRevMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`saferev-mark${compact ? " saferev-mark-compact" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M27.4 9.5H17.7a6.1 6.1 0 0 0 0 12.2h4.6a6.1 6.1 0 0 1 0 12.2H12.6" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M8 7.5v25M32 7.5v25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity=".42" />
      </svg>
    </span>
  );
}

function PlanIllustration() {
  return (
    <svg className="home-plan-art" viewBox="0 0 620 440" role="img" aria-labelledby="plan-art-title plan-art-desc">
      <title id="plan-art-title">Two floor plan revisions, clearly compared</title>
      <desc id="plan-art-desc">A dark architectural drawing with an earlier plan, a highlighted revision, and a clear exit route.</desc>
      <defs>
        <pattern id="plan-grid" width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M28 0H0V28" fill="none" stroke="#91a39a" strokeOpacity=".12" strokeWidth="1" />
        </pattern>
        <filter id="plan-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="13" floodColor="#111d1c" floodOpacity=".3" /></filter>
      </defs>
      <rect width="620" height="440" rx="18" fill="#263b39" />
      <rect width="620" height="440" rx="18" fill="url(#plan-grid)" />
      <g opacity=".65" transform="translate(67 74) rotate(-7 177 130)" filter="url(#plan-shadow)">
        <rect x="0" y="0" width="350" height="250" rx="5" fill="#e9e7dc" />
        <path d="M120 0v98H0m120 0h102v152M222 98h128M222 168h128M74 98v84h46m102-84v70" fill="none" stroke="#78857d" strokeWidth="5" />
        <path d="M0 182h74m0 0v68m148-82h-48m48 0v82" fill="none" stroke="#b5b6a8" strokeWidth="3" />
        <text x="22" y="36" fill="#68766e" fontSize="10" fontFamily="sans-serif" letterSpacing="2">REVISION A</text>
      </g>
      <g transform="translate(205 112) rotate(4 177 130)" filter="url(#plan-shadow)">
        <rect x="0" y="0" width="350" height="250" rx="5" fill="#f1efe5" />
        <path d="M120 0v98H0m120 0h102v152M222 98h128M222 168h128M74 98v84h46m102-84v70" fill="none" stroke="#556c62" strokeWidth="5" />
        <path d="M0 182h74m0 0v68m148-82h-48m48 0v82" fill="none" stroke="#b5b6a8" strokeWidth="3" />
        <rect x="126" y="106" width="86" height="54" rx="3" fill="#c9d5cb" stroke="#758e7c" strokeWidth="2" />
        <path d="M126 133h-36" stroke="#9a7458" strokeWidth="3" strokeDasharray="5 5" />
        <circle cx="86" cy="133" r="8" fill="#ae7666" stroke="#f1efe5" strokeWidth="4" />
        <path d="M24 220h278" stroke="#748978" strokeWidth="3" strokeDasharray="7 7" />
        <path d="m293 213 10 7-10 7" stroke="#748978" strokeWidth="3" fill="none" />
        <text x="22" y="36" fill="#56665c" fontSize="10" fontFamily="sans-serif" letterSpacing="2">REVISION B</text>
        <text x="136" y="139" fill="#44564c" fontSize="9" fontFamily="sans-serif" letterSpacing="1">ROOM 02</text>
      </g>
      <g transform="translate(38 367)">
        <rect width="150" height="38" rx="7" fill="#1d302f" stroke="#506662" />
        <circle cx="17" cy="19" r="4" fill="#c08b72" />
        <text x="30" y="23" fill="#e7e9dc" fontSize="11" fontFamily="sans-serif">Change identified</text>
      </g>
      <g transform="translate(201 367)">
        <rect width="155" height="38" rx="7" fill="#1d302f" stroke="#506662" />
        <path d="M17 13v12m-5-5 5 5 5-5" stroke="#b5c3ad" strokeWidth="1.7" fill="none" strokeLinecap="round" />
        <text x="31" y="23" fill="#e7e9dc" fontSize="11" fontFamily="sans-serif">Safety check run</text>
      </g>
    </svg>
  );
}

function IntroIllustration() {
  return (
    <svg className="home-intro-art" viewBox="0 0 560 360" role="img" aria-labelledby="idea-art-title idea-art-desc">
      <title id="idea-art-title">A small plan change, shown across two revisions</title>
      <desc id="idea-art-desc">Two simple floor plans show a cabinet moved to a new position in the current revision.</desc>
      <defs>
        <pattern id="idea-grid" width="22" height="22" patternUnits="userSpaceOnUse">
          <path d="M22 0H0V22" fill="none" stroke="#9aa79a" strokeOpacity=".19" strokeWidth="1" />
        </pattern>
        <filter id="idea-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="9" stdDeviation="10" floodColor="#34473f" floodOpacity=".09" />
        </filter>
      </defs>
      <rect x="1" y="1" width="558" height="358" rx="11" fill="#e7e9e0" stroke="#d5dbd1" />
      <rect x="1" y="1" width="558" height="358" rx="11" fill="url(#idea-grid)" />
      <g filter="url(#idea-shadow)">
        <rect x="22" y="43" width="222" height="274" rx="5" fill="#f4f2e9" stroke="#d4d9d0" />
        <rect x="316" y="43" width="222" height="274" rx="5" fill="#f4f2e9" stroke="#d4d9d0" />
      </g>
      <g fill="#718077" fontFamily="sans-serif" fontSize="9" fontWeight="700" letterSpacing="1.5">
        <text x="39" y="68">EARLIER PLAN</text>
        <text x="333" y="68">CURRENT PLAN</text>
      </g>
      <g fill="none" stroke="#667a6f" strokeLinecap="square" strokeWidth="3">
        <path d="M39 91h187v184H39zM145 91v72M145 163h81M39 220h57M96 220v55" />
        <path d="M333 91h187v184H333zM439 91v72M439 163h81M333 220h57M390 220v55" />
      </g>
      <g fill="none" stroke="#a6afa4" strokeWidth="1.5">
        <path d="M39 145h41m0 0a22 22 0 0 0-22 22M145 163h-24m24 0v24m81-24v-21m0 21h-24" />
        <path d="M333 145h41m0 0a22 22 0 0 0-22 22M439 163h-24m24 0v24m81-24v-21m0 21h-24" />
      </g>
      <g>
        <rect x="75" y="188" width="39" height="25" rx="2" fill="#e6d9c9" stroke="#a98568" strokeWidth="1.5" />
        <path d="M84 196h21M84 203h21" stroke="#b6967c" strokeWidth="1" />
        <rect x="369" y="188" width="39" height="25" rx="2" fill="none" stroke="#b69a7c" strokeDasharray="3 3" strokeWidth="1.5" />
        <rect x="454" y="188" width="39" height="25" rx="2" fill="#d5dfd3" stroke="#78917d" strokeWidth="1.5" />
        <path d="M463 196h21M463 203h21" stroke="#9aa998" strokeWidth="1" />
      </g>
      <g fill="none" stroke="#8a9a8d" strokeLinecap="round" strokeWidth="2">
        <path d="M252 183c12-16 42-16 55 0" strokeDasharray="4 5" />
        <path d="m300 176 7 7-9 3" />
      </g>
      <g fill="#8a7860" fontFamily="sans-serif" fontSize="8" fontWeight="700" letterSpacing="1.2">
        <text x="264" y="211">MOVED</text>
      </g>
      <g fill="#7e8e83">
        <circle cx="218" cy="294" r="3" />
        <circle cx="512" cy="294" r="3" />
      </g>
      <path d="M39 294h169M333 294h169" stroke="#d3d8cf" strokeWidth="1" />
    </svg>
  );
}

function WorkflowIllustration() {
  return (
    <div className="workflow-art" aria-label="Review workflow: compare, check, and decide">
      <div className="workflow-art-grid" />
      <div className="workflow-node workflow-node-a"><span>A</span><small>Earlier plan</small></div>
      <div className="workflow-node workflow-node-b"><span>B</span><small>Current plan</small></div>
      <div className="workflow-connector workflow-connector-one" />
      <div className="workflow-connector workflow-connector-two" />
      <div className="workflow-center"><span className="workflow-center-mark"><SafeRevMark compact /></span><strong>SafeRev</strong><small>One clear review</small></div>
      <div className="workflow-pill workflow-pill-top">Changes mapped</div>
      <div className="workflow-pill workflow-pill-bottom">Checks explained</div>
    </div>
  );
}

export function HomePage({ onGetStarted, onTrySample }: HomePageProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  return (
    <div className="home-page">
      <header className="home-header">
        <a className="home-brand" href="#top" aria-label="SafeRev home" onClick={closeMenu}>
          <SafeRevMark /><span>SafeRev<small>PLAN REVIEW</small></span>
        </a>
        <button className="home-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="home-navigation" onClick={() => setMenuOpen((open) => !open)}>
          {menuOpen ? "Close" : "Menu"}
        </button>
        <nav id="home-navigation" className={`home-nav${menuOpen ? " home-nav-open" : ""}`} aria-label="Main navigation">
          <a href="#approach" onClick={closeMenu}>How it works</a>
          <a href="#review" onClick={closeMenu}>The review</a>
          <a href="#for-teams" onClick={closeMenu}>For your team</a>
          <button className="home-nav-cta" type="button" onClick={() => { closeMenu(); onGetStarted(); }}>Open workspace <span aria-hidden="true">↗</span></button>
        </nav>
      </header>

      <main id="top">
        <section className="home-hero" aria-labelledby="hero-heading">
          <div className="home-hero-copy">
            <p className="home-eyebrow"><span /> A clearer way to review plan changes</p>
            <h1 id="hero-heading">Every revision<br />deserves a <em>closer look.</em></h1>
            <p className="home-hero-description">Compare building plans, understand what changed, and check the details that matter—before a revision moves forward.</p>
            <div className="home-hero-actions">
              <button className="home-primary" type="button" onClick={onGetStarted}>Get started <span aria-hidden="true">→</span></button>
              <button className="home-secondary" type="button" onClick={onTrySample}>Explore the sample <span aria-hidden="true">↓</span></button>
            </div>
            <p className="home-hero-note">A practical review workspace for design and safety teams.</p>
          </div>
          <div className="home-hero-visual"><PlanIllustration /><span className="hero-visual-caption"><span className="caption-dot" /> Two revisions, brought into focus</span></div>
          <a className="home-scroll-cue" href="#approach"><span /> Scroll to explore</a>
        </section>

        <section className="home-intro section-wrap" id="approach">
          <div className="home-intro-content">
            <div className="home-section-label"><span>01</span><span>THE IDEA</span></div>
            <p className="home-eyebrow home-eyebrow-light">Plan review, made understandable</p>
            <h2>See the revision.<br /><em>Understand the impact.</em></h2>
            <p>Small changes in a floor plan can create questions that are hard to spot by eye. SafeRev brings two versions together, highlights what moved or changed, and explains the safety checks around the current plan.</p>
          </div>
          <div className="home-intro-visual"><IntroIllustration /></div>
        </section>

        <section className="home-process section-wrap" id="review">
          <div className="home-section-head">
            <div><p className="home-eyebrow">A simple review flow</p><h2>From two plans<br /><em>to a clearer next step.</em></h2></div>
            <p>Keep the drawing, the changes, and the checks in one place—so your team can focus on the decision, not the paperwork.</p>
          </div>
          <div className="home-process-grid">
            <article className="home-process-card"><span className="process-number">01</span><div className="process-icon process-icon-plan" aria-hidden="true"><i /><i /><i /></div><h3>Bring revisions together</h3><p>Load two plan versions or inspect a drawing. SafeRev gives your review a shared starting point.</p><span className="process-rule" /></article>
            <article className="home-process-card"><span className="process-number">02</span><div className="process-icon process-icon-diff" aria-hidden="true"><i /><b>↔</b><i /></div><h3>See what changed</h3><p>Review moved, added, removed, and adjusted elements with the plan context close at hand.</p><span className="process-rule" /></article>
            <article className="home-process-card"><span className="process-number">03</span><div className="process-icon process-icon-check" aria-hidden="true"><i>✓</i><i>✓</i><i>!</i></div><h3>Check, then decide</h3><p>Run clear rule checks, consider a proposed change, and keep a human reviewer in the loop.</p><span className="process-rule" /></article>
          </div>
        </section>

        <section className="home-visual-story section-wrap">
          <div className="story-visual"><WorkflowIllustration /></div>
          <div className="story-copy"><p className="home-eyebrow">A shared view of the work</p><h2>Less hunting.<br /><em>More understanding.</em></h2><p>When a change needs attention, SafeRev connects the finding to the plan and the review history. Your team can see what was checked, what still needs attention, and what decision comes next.</p><a className="story-link" href="#for-teams">See how teams use SafeRev <span aria-hidden="true">→</span></a></div>
        </section>

        <section className="home-for-teams section-wrap" id="for-teams">
          <div className="home-for-teams-head"><p className="home-eyebrow">BUILT FOR THOUGHTFUL REVIEW</p><h2>Confidence comes<br />from <em>seeing the whole picture.</em></h2><p>SafeRev helps teams review plan changes with a consistent process and a clear record of the work.</p></div>
          <div className="home-team-points">
            <article><span className="team-point-icon">01</span><div><h3>For design teams</h3><p>Understand how a revision affects the layout before sharing it for review.</p></div></article>
            <article><span className="team-point-icon">02</span><div><h3>For safety reviewers</h3><p>See rule results in context and focus attention where a plan needs another look.</p></div></article>
            <article><span className="team-point-icon">03</span><div><h3>For project teams</h3><p>Keep a readable record of changes, checks, proposals, and review decisions.</p></div></article>
          </div>
        </section>

        <section className="home-final-cta">
          <div className="cta-orbit cta-orbit-one" /><div className="cta-orbit cta-orbit-two" />
          <div className="home-final-content"><SafeRevMark /><p className="home-eyebrow">YOUR NEXT REVIEW, CLEARER</p><h2>Start with the plan<br /><em>in front of you.</em></h2><p>Open the workspace to compare revisions, run checks, and review the result with your team.</p><div className="home-hero-actions"><button className="home-primary home-primary-light" type="button" onClick={onGetStarted}>Open SafeRev <span aria-hidden="true">→</span></button><button className="home-secondary home-secondary-light" type="button" onClick={onTrySample}>Try the sample review <span aria-hidden="true">↗</span></button></div></div>
        </section>
      </main>

      <footer className="home-footer"><a className="home-brand" href="#top"><SafeRevMark compact /><span>SafeRev<small>PLAN REVIEW</small></span></a><span>Plan revisions, reviewed with care.</span><a href="#top">Back to top ↑</a></footer>
    </div>
  );
}
