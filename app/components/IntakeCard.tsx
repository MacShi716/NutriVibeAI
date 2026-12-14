"use client";

import TodayCalories from "@/components/TodayCalories";
import WeekTrend from "@/components/WeekTrend";

/** One home card: today's running calorie sum on top, the 7-day trend below. */
export default function IntakeCard() {
  return (
    <section className="nv-card p-5" data-testid="intake-card">
      <TodayCalories bare />
      <div className="mt-4 border-t border-gray-100 pt-4">
        <WeekTrend bare />
      </div>
    </section>
  );
}
