import { describe, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import type { User } from "firebase/auth";
const h = vi.hoisted(() => ({
  send: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/accountSecurity", () => ({
  sendVerificationEmail: h.send,
  resendVerificationErrorMessage: () => "Couldn’t send the email. Try again.",
  changePassword: vi.fn(),
  requestEmailChange: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: h.success, error: h.error },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
const check = vi.hoisted(() => ({
  uid: null as string | null,
  over: () => {},
}));
vi.mock("@/lib/authLaunch", () => ({
  uncheckedSession: () => check.uid,
  onStoredSessionChecked: (listener: () => void) => {
    check.over = () => {
      check.uid = null;
      listener();
    };
    return () => {};
  },
}));
import SecuritySection from "../SecuritySection";
import { track } from "@/lib/lifecycleAnalytics";
function makeUser() {
  const user = {
    uid: "u1",
    email: "person@example.com",
    emailVerified: false,
    providerData: [{ providerId: "password" }],
    reload: vi.fn(async () => {
      user.emailVerified = true;
    }),
    getIdToken: vi.fn().mockResolvedValue("fresh-token"),
  };
  return user as unknown as User & typeof user;
}
beforeEach(() => vi.clearAllMocks());
describe("account verification", () => {
  it("explains when verification is required", () => {
    render(<SecuritySection inline user={makeUser()} />);
    expect(
      screen.getByText(/Verify your email to post or comment/)
    ).toHaveTextContent("keep logging workouts and meals");
    expect(
      screen.getByText(/Verify your email to post or comment/)
    ).toHaveTextContent("delete your account while unverified");
  });
  it("says neither while the launch is still checking the stored account", () => {
    check.uid = "u1";
    render(<SecuritySection inline user={makeUser()} />);
    expect(screen.getByText("person@example.com")).toBeVisible();
    expect(screen.queryByText("Not verified")).toBeNull();
    expect(screen.queryByText("Verified", { exact: true })).toBeNull();
    expect(screen.queryByText(/Verify your email to post/)).toBeNull();
    act(() => check.over());
    expect(screen.getByText("Not verified")).toBeVisible();
    expect(screen.getByText(/Verify your email to post/)).toBeVisible();
  });
  it("refreshes the security token before displaying Verified", async () => {
    const user = makeUser();
    render(<SecuritySection inline user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "I’ve verified" }));
    await screen.findByText("Verified", { exact: true });
    expect(user.getIdToken).toHaveBeenCalledWith(true);
    expect(h.success).toHaveBeenCalledWith("Email verified");
    // Settings' check is one of those that report the funnel event.
    expect(track).toHaveBeenCalledWith("email_verified", { method: "email" });
  });
  it("keeps a retry action when the refreshed token cannot be obtained", async () => {
    const user = makeUser();
    user.getIdToken.mockRejectedValueOnce(new Error("offline"));
    render(<SecuritySection inline user={user} />);
    fireEvent.click(screen.getByRole("button", { name: "I’ve verified" }));
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith(
        expect.stringContaining("Couldn’t check verification")
      )
    );
    expect(
      screen.queryByText("Verified", { exact: true })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I’ve verified" })).toBeEnabled();
    expect(h.success).not.toHaveBeenCalled();
  });
});
