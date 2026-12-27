"""Render plan amounts directly from backend records."""


def inr(amount: int) -> str:
    digits = str(abs(amount))
    groups = [digits[-3:]]
    digits = digits[:-3]
    while digits:
        groups.append(digits[-2:])
        digits = digits[:-2]
    return ("-" if amount < 0 else "") + "₹" + ",".join(reversed(groups))


def plan_reply(plan: dict, question: str, approved: bool = False) -> str:
    lines = list(plan.get("modification_notes", []))
    lines.append(f"Budget {inr(plan['budget'])} · Allocated {inr(plan['total_spend'])} · "
                 f"Remaining {inr(plan['remaining_budget'])}")
    lines.append(f"{plan['creator_count']} creators · {plan['total_posts']} posts · {plan['status']}")
    if plan["estimated_likes"] is not None:
        lines.append(f"Estimated likes across all posts — {plan['estimated_likes']:,.0f}. "
                     "This assumes similar engagement on repeated posts.")
    rows = plan["plan"]
    requested = [r for r in rows if r["creator"].casefold() in question.casefold()]
    for row in requested or rows[:3]:
        lines.append(f"@{row['creator']} · {row['post_count']} post(s) · {inr(row['total_cost'])}. "
                     f"{row['selection_reason']}")
    if plan.get("historical_topics"):
        lines.append("Related topics in the April 2019 forecast — " +
                     ", ".join(s.replace("_", " ") for s in plan["historical_topics"]) + ".")
    lines.append(plan["sample_limitation"])
    if not plan["valid"]:
        lines.extend(plan["errors"])
        lines.append("Resolve these issues before approval.")
    elif approved:
        lines.append("This version was approved. No campaign was executed.")
    else:
        lines.append("The allocation passes the budget and creator rules. Review the full list and "
                     "your requirements in Final Approval before confirming.")
    return "\n\n".join(lines)
