"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Search, X } from "lucide-react";
import { useState } from "react";
import type { FormEvent, RefObject } from "react";

type SiteHeaderProps = {
  currentSearch?: string;
  onSearchChange?: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  playHref?: string;
  playLabel?: string;
};

export function SiteHeader({ currentSearch, onSearchChange, inputRef, playHref, playLabel }: SiteHeaderProps) {
  const router = useRouter();
  const [localSearch, setLocalSearch] = useState("");
  const value = currentSearch ?? localSearch;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (onSearchChange) return;
    const query = value.trim();
    router.push(query ? `/?q=${encodeURIComponent(query)}#explore` : "/#explore");
  }

  function handleChange(next: string) {
    if (onSearchChange) onSearchChange(next);
    else setLocalSearch(next);
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" href="/" aria-label="Gamez home">
          <Image src="/brand-mark.svg" alt="" width={38} height={38} priority />
          <span>gamez<span className="brand-period">.</span></span>
        </Link>

        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/#explore" className="nav-link nav-link-active">Explore</Link>
          <Link href="/#categories" className="nav-link">Categories</Link>
          <Link href="/#about" className="nav-link">The Gamez way</Link>
          <Link href="/developers" className="nav-link">For developers</Link>
        </nav>

        <div className="header-tools">
          <form className="search-box" role="search" onSubmit={handleSubmit}>
            <Search size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="site-search">Search games</label>
            <input
              id="site-search"
              ref={inputRef}
              type="search"
              value={value}
              onChange={(event) => handleChange(event.target.value)}
              placeholder="Find a game"
              autoComplete="off"
            />
            {value ? (
              <button className="search-clear" type="button" aria-label="Clear search" onClick={() => handleChange("")}>
                <X size={15} />
              </button>
            ) : (
              <kbd className="search-shortcut" aria-hidden="true">⌘ K</kbd>
            )}
          </form>
          <Link className="header-cta" href={playHref ?? "/#explore"}>
            <span>{playLabel ?? "Browse games"}</span><ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
