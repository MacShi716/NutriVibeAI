"use client";

import { useEffect } from "react";
import { useUi } from "@/components/UiProvider";
import { bindNativeShell, isNativeApp, syncNativeReminders } from "@/lib/native-reminders";
import { REMINDERS_EVENT, SUPPLEMENTS_EVENT } from "@/lib/storage";

/** 폰 앱에서만 동작한다. 웹사이트에서는 네이티브 플러그인을 호출하지 않는다. */
export default function NativeShell() {
  const { t } = useUi();

  useEffect(() => {
    if (!isNativeApp()) return;
    const sync = () => {
      void syncNativeReminders(t);
    };
    sync();
    window.addEventListener(REMINDERS_EVENT, sync);
    window.addEventListener(SUPPLEMENTS_EVENT, sync);
    let remove: Array<() => Promise<void>> = [];
    let cancelled = false;
    void bindNativeShell(sync).then((disposers) => {
      if (cancelled) {
        void Promise.all(disposers.map((dispose) => dispose()));
        return;
      }
      remove = disposers;
    });
    return () => {
      cancelled = true;
      window.removeEventListener(REMINDERS_EVENT, sync);
      window.removeEventListener(SUPPLEMENTS_EVENT, sync);
      void Promise.all(remove.map((dispose) => dispose()));
    };
  }, [t]);

  return null;
}
