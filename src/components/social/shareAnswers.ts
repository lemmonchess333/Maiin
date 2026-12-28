import { EyeOff, Globe, Users } from "lucide-react";
import type { Answer } from "@/components/ui/AnswerRows";
import type { ShareVisibility } from "@/lib/shareComposer";

/** Who sees a post, as every question about it says it. */
export const AUDIENCE_ANSWERS: Record<ShareVisibility, Answer> = {
  followers: {
    id: "followers",
    icon: Users,
    title: "Followers",
    sub: "People who follow you",
  },
  public: {
    id: "public",
    icon: Globe,
    title: "Everyone",
    sub: "Also shown in Explore",
  },
};
export const DONT_SHARE = { id: "never", icon: EyeOff, title: "Don’t share" };
