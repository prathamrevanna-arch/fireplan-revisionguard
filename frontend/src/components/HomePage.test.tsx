import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomePage } from "./HomePage";

describe("SafeRev home page", () => {
  it("explains the product and connects the primary actions", () => {
    const onGetStarted = vi.fn();
    const onTrySample = vi.fn();
    render(<HomePage onGetStarted={onGetStarted} onTrySample={onTrySample} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Every revision\s*deserves a closer look/i);
    expect(screen.getByRole("img", { name: /Two floor plan revisions, clearly compared/i })).toBeInTheDocument();
    expect(screen.queryByText(/Clarity for the next decision/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    fireEvent.click(screen.getByRole("button", { name: /Explore the sample/i }));

    expect(onGetStarted).toHaveBeenCalledOnce();
    expect(onTrySample).toHaveBeenCalledOnce();
  });

  it("provides the scroll sections and an accessible mobile menu", () => {
    render(<HomePage onGetStarted={vi.fn()} onTrySample={vi.fn()} />);

    expect(screen.getByRole("navigation", { name: /Main navigation/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /How it works/i })).toHaveAttribute("href", "#approach");
    expect(screen.getByRole("link", { name: /The review/i })).toHaveAttribute("href", "#review");
    const menu = document.querySelector<HTMLButtonElement>(".home-menu-toggle");
    expect(menu).not.toBeNull();
    fireEvent.click(menu!);
    expect(menu).toHaveAttribute("aria-expanded", "true");
  });
});
