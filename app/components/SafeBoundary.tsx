"use client";

import { Component, type ReactNode } from "react";

/** Renders nothing instead of crashing the page when an optional block (e.g. the 3D view) throws. */
export default class SafeBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return this.props.fallback ?? null;
    return this.props.children;
  }
}
