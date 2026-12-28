"use client";

import { ActionForm } from "@/components/action-form";
import { staffLogin, workerLogin } from "@/lib/actions/auth";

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

export function WorkerLoginForm() {
  return (
    <ActionForm action={workerLogin} submitLabel="Sign in" pendingLabel="Checking..." className="flex flex-col gap-4">
      <div>
        <label htmlFor="worker-phone" className="field-label">
          Mobile number
        </label>
        <input
          id="worker-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          className="field-input"
          placeholder="09171234567"
        />
      </div>
      <div>
        <label htmlFor="worker-pin" className="field-label">
          6-digit PIN
        </label>
        <input
          id="worker-pin"
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{6}"
          maxLength={6}
          required
          className="field-input"
        />
        <span className="field-help">Given to you by the site engineer.</span>
      </div>
    </ActionForm>
  );
}
