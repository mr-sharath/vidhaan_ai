'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Scale, ArrowLeft, Sun, Moon, ShieldCheck } from 'lucide-react';

export default function PrivacyPolicy() {
  const [darkMode, setDarkMode] = useState<boolean>(false);

  useEffect(() => {
    const cachedTheme = localStorage.getItem('vidhaan_theme');
    if (cachedTheme === 'dark') {
      setDarkMode(true);
      document.documentElement.classList.add('dark');
    } else {
      setDarkMode(false);
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    if (newMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('vidhaan_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('vidhaan_theme', 'light');
    }
  };

  const sectionClass = "text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display";
  const listClass = "list-disc pl-6 space-y-1.5 text-xs";

  return (
    <div className="min-h-screen bg-[#fdfbf7] dark:bg-[#0d131a] text-slate-800 dark:text-slate-200 transition-colors duration-250">
      {/* Top Header Controls */}
      <header className="bg-[#0f2942] text-white py-4 px-6 border-b-4 border-[#f57c00] shadow-md sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-white/10 text-slate-300 hover:text-white rounded-lg transition-all text-xs font-bold"
            >
              <ArrowLeft size={14} />
              <span>Back to App</span>
            </Link>
            <span className="text-slate-500">|</span>
            <div className="flex items-center gap-2">
              <Scale size={20} className="text-amber-500" />
              <span className="font-display font-bold text-sm tracking-tight text-white uppercase">
                Privacy Policy
              </span>
            </div>
          </div>
          <button
            onClick={toggleTheme}
            className="flex items-center justify-center p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-all"
            title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-3xl mx-auto px-6 py-12 md:py-16 space-y-8 animate-slide-in">
        <div className="text-center space-y-3 pb-6 border-b border-slate-200 dark:border-[#243242]">
          <h1 className="text-3xl md:text-4xl font-display font-extrabold text-[#0f2942] dark:text-amber-500 tracking-tight uppercase">
            Privacy Policy
          </h1>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Last Updated: December 11, 2026 • Version 2.0 • India (DPDP Act, 2023)
          </p>
        </div>

        {/* Highlight Callout */}
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-3">
          <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-500 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-350">
            <strong className="text-[#0f2942] dark:text-emerald-500 block mb-1">
              DATA SECURITY SUMMARY
            </strong>
            Passwords are hashed with PBKDF2-HMAC-SHA256 (600,000 iterations, per-user random salt) — never stored or transmitted in plain text. Access tokens live only in your browser&apos;s memory; the long-lived refresh token is an httpOnly, Secure cookie that page scripts cannot read. We do not sell your research queries, we do not use them to train models, and we do not run advertising or behavioural tracking.
          </div>
        </div>

        {/* Sections */}
        <div className="space-y-6 text-sm leading-relaxed font-sans text-slate-700 dark:text-slate-300">
          <section className="space-y-2">
            <h2 className={sectionClass}>1. Who We Are (Data Fiduciary)</h2>
            <p>
              This Privacy Policy is issued by <strong>Vidhaan AI</strong> (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;), the entity that operates the Vidhaan AI legal research platform, and we act as the <strong>Data Fiduciary</strong> and <strong>Data Principal</strong> under the Digital Personal Data Protection Act, 2023 (&ldquo;DPDP Act&rdquo;) and the Digital Personal Data Protection Rules, 2025. We determine the purpose and means of processing your personal data and we are accountable for it.
            </p>
            <p>
              This policy applies to the Vidhaan AI web application, the research notebooks and vaults we provide, and the API that powers them. It does not apply to third-party websites we merely link to.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>2. Information We Collect</h2>
            <p>
              To provide a functional chat interface and preserve your workspace notebooks, we collect the following elements:
            </p>
            <ul className={listClass}>
              <li>
                <strong>Account Credentials:</strong> Your email address and, if you sign up with a password, a PBKDF2-HMAC-SHA256 hash of that password. Each account uses a unique random 16-byte salt and 600,000 iterations. We never store your plaintext password, never log it, and never transmit it to any model provider. Passwords created before this policy was published used the same PBKDF2 construction with 100,000 iterations; those hashes are transparently re-hashed to the current parameters the first time you sign in.
              </li>
              <li>
                <strong>Identity and Authentication Records:</strong> If you sign in with Google, we store your Google account identifier, your email address, and whether Google has verified that address. We never receive or store your Google password.
              </li>
              <li>
                <strong>Workspace History:</strong> Prompt queries, chatbot response outputs, statutory source citations, and the citation indexes bookmarked in your Research Notebook.
              </li>
              <li>
                <strong>Uploaded Documents:</strong> Files you place in a Knowledge Vault (PDF, DOCX or TXT) together with their name, size and processing status. These are stored in an encrypted object store (AWS S3 or Cloudflare R2) and are accessible only to you.
              </li>
              <li>
                <strong>Session and Security Records:</strong> A per-session token version counter, a SHA-256 hash of each issued refresh token, the user-agent string of the requesting browser, and the creation, expiry and revocation timestamps of every session. Raw refresh tokens are never stored.
              </li>
              <li>
                <strong>Rate Limit Settings:</strong> The per-user request-per-minute and request-per-hour quotas attached to your account, which administrators may adjust for abuse prevention.
              </li>
              <li>
                <strong>Theme and UI State:</strong> Local settings (light/dark layout state) preserved in your browser to sustain design selections. These never leave your device.
              </li>
            </ul>
            <p>
              We do <strong>not</strong> collect special category data (such as health or biometric information), and the platform is not directed at children under 18. Please do not submit sensitive personal data about third parties in your prompts or vault documents.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>3. Subprocessors and Third-Party Data Processing</h2>
            <p>
              Vidhaan AI utilizes state-of-the-art Large Language Models provided by external entities to generate analytical responses. The following categories of providers act as <strong>subprocessors</strong> and process personal data on our behalf, strictly on our instructions and only to the extent needed to provide the service:
            </p>
            <ul className={listClass}>
              <li><strong>Google (Gemini API):</strong> text embeddings and, where configured as a fallback, inference.</li>
              <li><strong>Groq (Meta-hosted open-weight models):</strong> primary inference for chat completions.</li>
              <li><strong>OpenRouter:</strong> fallback inference routing when the primary provider is unavailable or rate limited. OpenRouter receives the prompt text and the model response context as a subprocessor.</li>
              <li><strong>Google OAuth:</strong> authentication and account verification for &ldquo;Sign in with Google&rdquo;.</li>
              <li><strong>Object storage providers (AWS S3 / Cloudflare R2):</strong> storage of vault documents.</li>
              <li><strong>Infrastructure providers (e.g. Render for the API host, Vercel for the web frontend, and a managed PostgreSQL provider such as Render or Supabase):</strong> hosting, database and backup storage.</li>
            </ul>
            <p className="bg-[#0f2942]/5 dark:bg-[#151e29] p-3 rounded-lg border border-slate-200 dark:border-[#243242] text-xs leading-normal">
              <strong>IMPORTANT:</strong> When you send a prompt, the conversational context and any matching statutory documents retrieved from our database are transmitted via secure APIs to third-party endpoints (specifically Google Gemini, Groq and OpenRouter). This data is subject to the privacy policies of those API providers. No passwords, no OAuth credentials and no email addresses are ever transmitted to these model providers. Some of these providers process data outside India; where they do, the transfer is governed by their standard contractual clauses and data-processing terms, and we instruct them not to use your content for their own model training.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>4. Data Usage & AI Training Policy</h2>
            <p>
              We use your email address solely to authenticate your workspace login session and to administer your account. We store chat history to allow you to review and rename your past legal queries.
            </p>
            <p>
              <strong>No Model Training:</strong> We explicitly state that Vidhaan AI does NOT use your private prompt logs, legal questions, uploaded vault documents or brief annotations to train, fine-tune, or validate our own custom dense-sparse models. Your workspace remains entirely your own.
            </p>
            <p>
              <strong>No Sale, No Advertising:</strong> We do not sell or rent personal data, we do not build advertising profiles, and we do not run advertising or behavioural-tracking cookies. The only cookie we set is the strictly necessary, httpOnly session cookie described in Section 5.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>5. Cookies, Tokens and Session Security</h2>
            <ul className={listClass}>
              <li><strong>Access token:</strong> A short-lived (60 minute) JSON Web Token returned in the response body. The browser keeps it in memory only. It is never written to <code className="font-mono text-[11px]">localStorage</code>, <code className="font-mono text-[11px]">sessionStorage</code> or a cookie, so a cross-site scripting payload cannot read it out of persistent storage.</li>
              <li><strong>Refresh token:</strong> A 7-day credential delivered in an <code className="font-mono text-[11px]">httpOnly</code>, <code className="font-mono text-[11px]">Secure</code>, <code className="font-mono text-[11px]">SameSite=None</code> cookie scoped to <code className="font-mono text-[11px]">/api/auth</code>. Because it is httpOnly, page scripts and extensions cannot read it. It is rotated on every use — presenting a previously used refresh token invalidates it — and only its SHA-256 hash is retained server-side, so a database leak cannot be replayed as a valid session.</li>
              <li><strong>Revocation:</strong> Signing out revokes the session server-side. Administrators can invalidate every outstanding token for an account by incrementing a per-user token version. Google sign-in hands the browser a single-use code that expires after 120 seconds and is exchanged over a POST request — a JWT is never placed in a URL, where it could leak through the browser history, referrer headers or proxy logs.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>6. Encryption and Security Standards</h2>
            <ul className={listClass}>
              <li><strong>In transit:</strong> All traffic between your browser, our API, our database and our object store is protected by TLS. Credentialed cross-site requests are restricted to an explicit allow-list of exact origins; wildcard origin matching is not used.</li>
              <li><strong>At rest:</strong> Uploaded vault documents are held in an encrypted object store (server-side encryption at rest provided by the storage provider). Our managed PostgreSQL database relies on the database provider&apos;s encryption at rest for the storage layer. We additionally protect credentials with one-way salted hashing, so a password is never recoverable from our systems even by us.</li>
              <li><strong>Access control:</strong> Every vault, document, thread and citation is scoped to its owner; access is checked on every request. Signing keys are supplied exclusively through the deployment environment, and the service refuses to start in production if the signing key is missing, short, or a known placeholder value.</li>
            </ul>
            <p>
              We maintain industry-standard security protocols to guard your credentials and workspace logs against unauthorized access, leakage, or loss. However, no database transmission or internet storage is 100% secure. Please protect your account credentials and sign out of public terminals.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>7. Data Retention</h2>
            <p>
              We retain personal data only for as long as it is needed for the purpose it was collected, or for longer where the law requires it:
            </p>
            <ul className={listClass}>
              <li><strong>Account data, chat history, notebook citations and uploaded documents:</strong> retained until you delete them yourself or delete your account, at which point they are removed from the primary database and from object storage.</li>
              <li><strong>Refresh session records:</strong> revoked and expired session rows are purged within 30 days of their expiry.</li>
              <li><strong>OAuth exchange codes:</strong> expire 120 seconds after issue and are burned on first use; expired codes are removed within 24 hours.</li>
              <li><strong>Backups:</strong> encrypted database backups are retained on a rolling 30-day window, after which the affected snapshot is overwritten.</li>
              <li><strong>Operational logs held by our infrastructure providers:</strong> retained for a maximum of 30 days under their standard terms.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>8. Data Control, Deletion and Data Principal Rights</h2>
            <p>
              We believe in complete user sovereignty over legal workspace data. Under the DPDP Act you have the right to access, correct, complete, update, erase and withdraw consent for your personal data. You can exercise most of these rights directly:
            </p>
            <ul className={listClass}>
              <li><strong>Clear Chat History:</strong> You can wipe all chat threads, messages, and indexes from our databases by navigating to your <strong>Profile & Settings</strong> tab and selecting &quot;Clear Chat History&quot;.</li>
              <li><strong>Delete Vault or Document:</strong> Individual uploaded documents and entire vaults can be deleted from the vault panel; deleting them removes the underlying file from object storage.</li>
              <li><strong>Delete Account:</strong> You can completely and permanently delete your user record and all associated history, notebook annotations, and session data by selecting &quot;Delete Account&quot;. This action is irreversible and wipes your credentials instantly.</li>
              <li><strong>Withdraw Consent / Nominate:</strong> You may withdraw consent for non-essential processing, nominate another person to exercise your rights on your behalf, or ask us to stop processing, by writing to our Grievance Officer (Section 10).</li>
            </ul>
            <p>
              We verify the requester before acting on an identity request. Where a request cannot be completed within the statutory period, we will explain the reason and the expected completion date in writing.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>9. Cross-Border Transfers</h2>
            <p>
              Some subprocessors listed in Section 3 process data on servers outside India, including the United States and the European Economic Area. Where personal data is transferred outside India, we rely on the provider&apos;s standard contractual clauses and data-processing terms, we limit the transfer to the minimum data required for the service, and we instruct the recipient not to use the data for its own purposes or for model training. A list of the current subprocessors is available on request.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>10. Grievance Redressal (DPDP Act, 2023)</h2>
            <p>
              In accordance with Section 35 of the DPDP Act and the Digital Personal Data Protection Rules, 2025, we have appointed a <strong>Data Protection Grievance Officer</strong> for Vidhaan AI.
            </p>
            <ul className={listClass}>
              <li><strong>Grievance Officer:</strong> Data Protection Grievance Officer, Vidhaan AI</li>
              <li><strong>Email:</strong> <span className="font-mono text-[#f57c00] font-bold">privacy@vidhaanai.online</span> (copy to <span className="font-mono text-[#f57c00] font-bold">support@vidhaanai.online</span>)</li>
              <li><strong>Post:</strong> Vidhaan AI, Data Protection Grievance Officer, Vidhaan AI Legal Technology, India</li>
              <li><strong>Acknowledgement:</strong> within 7 days of receipt of the grievance.</li>
              <li><strong>Resolution:</strong> within 30 days of receipt. If a complaint is not resolved to the Data Principal&apos;s satisfaction within that period, the Data Principal may appeal to the Data Protection Board of India, which can be reached through the Board&apos;s official channels.</li>
            </ul>
            <p>
              Complaints about our privacy practices, subprocessors, data security or data-principal rights should be raised with the Grievance Officer first. We do not retaliate against any Data Principal who exercises a right under the DPDP Act.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>11. Changes to This Policy</h2>
            <p>
              We may update this policy to reflect changes in the product, our subprocessors or the law. The &ldquo;Last Updated&rdquo; date at the top of this page always reflects the current version. Material changes affecting your rights will be announced in the application before they take effect.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className={sectionClass}>12. Contact Us</h2>
            <p>
              If you have any questions, concerns, or feedback regarding your privacy or the platform&apos;s data policies, please reach out to us at:
            </p>
            <p className="font-mono text-[#f57c00] font-bold">
              support@vidhaanai.online
            </p>
          </section>
        </div>

        {/* Page Footer */}
        <div className="border-t border-slate-200 dark:border-[#243242] pt-6 flex justify-between items-center text-xs text-slate-500 font-mono">
          <span>© {new Date().getFullYear()} Vidhaan AI</span>
          <Link href="/terms" className="text-[#f57c00] hover:underline font-semibold">
            View Terms of Service
          </Link>
        </div>
      </main>
    </div>
  );
}
