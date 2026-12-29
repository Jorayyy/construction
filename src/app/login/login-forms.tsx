"use client";

import { ActionForm } from "@/components/action-form";
import { staffLogin } from "@/lib/actions/auth";

export function StaffLoginForm() {
  return (
    <ActionForm action={staffLogin} submitLabel="Sign in" pendingLabel="Checking..." className="flex flex-col gap-4">
      <div>
        <label htmlFor="staff-email" className="field-label">
          Work email
        </label>
        <input
          id="staff-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="field-input"
          placeholder="name@company.ph"
        />
      </div>
      <div>
        <label htmlFor="staff-password" className="field-label">
          Password
        </label>
        <input
          id="staff-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          minLength={1}
          className="field-input"
        />
      </div>
    </ActionForm>
  );
}
