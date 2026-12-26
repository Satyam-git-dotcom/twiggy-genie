// Translate explicit phrases before planning. Never infer consent from a substring.
export function interpret(text) {
  const raw = text
    .toLowerCase()
    .trim()
    .replace(/[.!?।]+$/, "");
  if (
    /^(haan ji|han ji|haan confirm karo|haan order karo|हाँ|हां|हाँ जी|हां जी)$/.test(
      raw,
    )
  )
    return "haan";
  if (/^(nahi|nahin|nhi|नहीं|नही|mat karo|rehne do)$/.test(raw)) return "no";
  if (
    /^(?:mera )?order (?:kahan|kaha|kidhar) (?:hai|h|pahucha)|^मेरा ऑर्डर कहाँ है$/.test(
      raw,
    )
  )
    return "track my order";
  if (
    /^(?:mera )?order cancel (?:kar do|kardo|karo)$|^ऑर्डर कैंसिल करो$/.test(raw)
  )
    return "cancel my order";
  if (/^(cart dikhao|bill dikhao|cart dikha do|कार्ट दिखाओ)$/.test(raw))
    return "preview";
  if (/^(cart khali (karo|kar do)|कार्ट खाली करो)$/.test(raw))
    return "clear cart";
  if (/^(wahi phir se|mera usual|वही फिर से)$/.test(raw)) return "my usual";
  if (/^(?:isko |ise )?(?:do|2|दो) (?:kar do|kardo|karo|कर दो|करो)$/.test(raw))
    return "make it two";
  if (/^(?:isko |ise )?(?:ek|1|एक) (?:kar do|kardo|karo|कर दो|करो)$/.test(raw))
    return "make it one";
  if (
    /^(?:thoda |isko )?(?:kam (?:teekha|tikha)|mirchi kam|कम तीखा)(?: kar do| karo| chahiye| करो)?$/.test(
      raw,
    )
  )
    return "less spicy";
  return raw
    .replace(/[०-९]/g, (x) => String(x.charCodeAt(0) - 2406))
    .replace(
      /मूंगफली|मूँगफली|\b(?:mungfali|moongfali|moongphali|mungphali|singdana)\b/g,
      " peanut ",
    )
    .replace(/दूध|\bdoodh\b/g, " milk ")
    .replace(/अंडा|अंडे?|\banda|\bande\b/g, " egg ")
    .replace(/बिना|बगैर|\bbina\b/g, " without ")
    .replace(/नहीं चाहिए|नहीं|मत डालो/g, " nahi ")
    .replace(/\s+/g, " ")
    .replace(
      /(peanuts?|milk|dairy|eggs?|soy|gluten|tree nuts?|shellfish) (?:ke bina|se allergy|nahi|nahin|nhi|mat (?:daal|dal)\w*)\b/g,
      "no $1",
    )
    .replace(
      /(peanuts?|milk|dairy|eggs?|soy|gluten|tree nuts?|shellfish) ke without/g,
      "without $1",
    )
    .replace(/रुपये?|रुपए|\b(?:rupaye|rupay|rupees?|rs)\b/g, " ")
    .replace(
      /(?:₹\s*)?([\d,]+)\s*(?:ke (?:andar|under)|tak|तक|के अंदर)/g,
      "within $1",
    )
    .replace(/(?:₹\s*)?([\d,]+)\s*(?:se kam|से कम)/g, "under $1")
    .replace(/मिनट|\bmins?\b/g, " min ")
    .replace(/शाकाहारी|वेज|\bshakahari\b/g, " veg ")
    .replace(/जैन/g, " jain ")
    .replace(/कम तीखा|\bkam (?:teekha|tikha)|\b(?:halka|halki)\b/g, " mild ")
    .replace(/तीखा|तीखी|\b(?:teekhi|tikhi|chatpata|masaledar)\b/g, " spicy ")
    .replace(/मीठा|\b(?:meetha|mitha|mithai)\b/g, " dessert ")
    .replace(/सस्ता|\bsasta\b/g, " cheap lunch ")
    .replace(/डोसा/g, " dosa ")
    .replace(/पनीर/g, " paneer ")
    .replace(/बिरयानी/g, " biryani ")
    .replace(/इडली/g, " idli ")
    .replace(/नाश्ता|\bnashta\b/g, " breakfast ")
    .replace(/(?:\bdo|दो) (?:logo?n?|लोगों) (?:ke liye|के लिए)/g, "for two")
    .replace(/\s+/g, " ")
    .trim();
}
export function localReply(reply, hi) {
  if (!hi) return reply.text;
  if (reply.kind === "preview")
    return reply.text
      .replace(" from ", " • ")
      .replace(" min to ", " min • ")
      .replace(
        "This exceeds ₹2,000 and needs two approvals.",
        "₹2,000 se zyada hai, do baar haan bolna hoga.",
      )
      .replace(
        "Place this order? Say yes to confirm.",
        "Order karun? Confirm karne ke liye haan boliye.",
      );
  return (
    {
      paused: "Theek hai, order nahi kiya. Cart save hai.",
      cleared: "Cart khaali hai.",
      placed:
        "Order ho gaya! " +
        reply.order?.restaurant +
        " se delivery ka update yahin milega.",
      cancelled: "Order cancel ho gaya.",
      reconfirm: reply.text.replace(
        "is above ₹2,000. Say yes again to approve this total.",
        "₹2,000 se zyada hai. Confirm karne ke liye dobara haan boliye.",
      ),
    }[reply.kind] || reply.text
  );
}
