import os

file_path = "E:/FYP Final/fypinsightai/src/app/analysis/page.tsx"
with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# KPI_CARDS emojis
content = content.replace('icon: "🎯"', 'icon: "●"')
content = content.replace('icon: "✅"', 'icon: "●"')

with open(file_path, "w", encoding="utf-8") as f:
    f.write(content)
print("Fixed analysis/page.tsx")

# ── AIProcessingModal.tsx ──
file_path2 = "E:/FYP Final/fypinsightai/src/components/AIProcessingModal.tsx"
with open(file_path2, "r", encoding="utf-8") as f:
    content2 = f.read()

# Model icons — replace AI-hinting emojis with neutral ones
replacements = {
    '{ name: "k-Means Clustering", icon: "🎯"': '{ name: "k-Means Clustering", icon: "◎"',
    '{ name: "PCA (Principal Component Analysis)", icon: "📉"': '{ name: "PCA (Principal Component Analysis)", icon: "◇"',
    '{ name: "Association Rule Learning (Apriori)", icon: "🔗"': '{ name: "Association Rule Learning (Apriori)", icon: "⬡"',
    'icon: "📈",': 'icon: "▲",',
    'icon: "🧮",': 'icon: "≡",',
    'icon: "🎯",': 'icon: "◎",',
    'icon: "📉",': 'icon: "◇",',
    'icon: "🧬",': 'icon: "⬢",',
    'icon: "🔗",': 'icon: "⬡",',
    'icon: "📊",': 'icon: "▦",',
    'icon: "🔮"': 'icon: "◈"',
    '{ id: "timeseries", icon: "📈"': '{ id: "timeseries", icon: "▲"',
}

for old, new in replacements.items():
    content2 = content2.replace(old, new)

# The checkmark
content2 = content2.replace('<span style={{ fontSize: "1.1rem" }}>✅</span>', '<span style={{ fontSize: "1.1rem" }}>✓</span>')

with open(file_path2, "w", encoding="utf-8") as f:
    f.write(content2)
print("Fixed AIProcessingModal.tsx")

# ── dashboard/page.tsx ──
file_path3 = "E:/FYP Final/fypinsightai/src/app/dashboard/page.tsx"
with open(file_path3, "r", encoding="utf-8") as f:
    content3 = f.read()

dash_replacements = {
    '{ icon: "✏️"': '{ icon: "Edit"',
    'icon: "📁"': 'icon: "■"',
    'icon: "📊"': 'icon: "▦"',
    '"⭐ "': '""',
    '>⭐<': '><',  # standalone star display
    '⚠️ Are you sure': 'Are you sure',
    '>🏢<': '><',
    '>🔗<': '><',
}

for old, new in dash_replacements.items():
    content3 = content3.replace(old, new)

with open(file_path3, "w", encoding="utf-8") as f:
    f.write(content3)
print("Fixed dashboard/page.tsx")

# ── forgot-password/page.tsx ──
file_path4 = "E:/FYP Final/fypinsightai/src/app/forgot-password/page.tsx"
with open(file_path4, "r", encoding="utf-8") as f:
    content4 = f.read()

content4 = content4.replace("⚠️ {error}", "{error}")

with open(file_path4, "w", encoding="utf-8") as f:
    f.write(content4)
print("Fixed forgot-password/page.tsx")

# ── login/page.tsx ──
file_path5 = "E:/FYP Final/fypinsightai/src/app/login/page.tsx"
with open(file_path5, "r", encoding="utf-8") as f:
    content5 = f.read()

content5 = content5.replace('<span style={{ flexShrink: 0 }}>⚠️</span>', '')

with open(file_path5, "w", encoding="utf-8") as f:
    f.write(content5)
print("Fixed login/page.tsx")

# ── signup/page.tsx ──
file_path6 = "E:/FYP Final/fypinsightai/src/app/signup/page.tsx"
with open(file_path6, "r", encoding="utf-8") as f:
    content6 = f.read()

content6 = content6.replace("⚠️ {error}", "{error}")

with open(file_path6, "w", encoding="utf-8") as f:
    f.write(content6)
print("Fixed signup/page.tsx")

# ── CTASection.tsx ──
file_path7 = "E:/FYP Final/fypinsightai/src/components/CTASection.tsx"
with open(file_path7, "r", encoding="utf-8") as f:
    content7 = f.read()

content7 = content7.replace("🎉 Free to Start", "Free to Start")
content7 = content7.replace("🚀 Join Now", "Join Now")

with open(file_path7, "w", encoding="utf-8") as f:
    f.write(content7)
print("Fixed CTASection.tsx")

# ── FeaturesSection.tsx ──
file_path8 = "E:/FYP Final/fypinsightai/src/components/FeaturesSection.tsx"
with open(file_path8, "r", encoding="utf-8") as f:
    content8 = f.read()

content8 = content8.replace('icon: "💬"', 'icon: "◯"')

with open(file_path8, "w", encoding="utf-8") as f:
    f.write(content8)
print("Fixed FeaturesSection.tsx")

# ── HeroSection.tsx ──
file_path9 = "E:/FYP Final/fypinsightai/src/components/HeroSection.tsx"
with open(file_path9, "r", encoding="utf-8") as f:
    content9 = f.read()

content9 = content9.replace("🚀 Get Started for Free", "Get Started for Free")
content9 = content9.replace('{["👩‍💼", "👨‍🏫", "👩‍🔬", "👨‍💻"]', '{["●", "●", "●", "●"]')

with open(file_path9, "w", encoding="utf-8") as f:
    f.write(content9)
print("Fixed HeroSection.tsx")

# ── HowItWorksSection.tsx ──
file_path10 = "E:/FYP Final/fypinsightai/src/components/HowItWorksSection.tsx"
with open(file_path10, "r", encoding="utf-8") as f:
    content10 = f.read()

content10 = content10.replace('icon: "📊"', 'icon: "▦"')

with open(file_path10, "w", encoding="utf-8") as f:
    f.write(content10)
print("Fixed HowItWorksSection.tsx")

# ── Navbar.tsx ──
file_path11 = "E:/FYP Final/fypinsightai/src/components/Navbar.tsx"
with open(file_path11, "r", encoding="utf-8") as f:
    content11 = f.read()

content11 = content11.replace("🚪 Sign Out", "Sign Out")

with open(file_path11, "w", encoding="utf-8") as f:
    f.write(content11)
print("Fixed Navbar.tsx")

# ── PreviewSection.tsx ──
file_path12 = "E:/FYP Final/fypinsightai/src/components/PreviewSection.tsx"
with open(file_path12, "r", encoding="utf-8") as f:
    content12 = f.read()

content12 = content12.replace("📊 Live Preview", "Live Preview")
content12 = content12.replace('"📊 Overview"', '"Overview"')
content12 = content12.replace('"📈 Trends"', '"Trends"')
content12 = content12.replace('"💬 Chat"', '"Chat"')
content12 = content12.replace('"⚙️ Settings"', '"Settings"')
content12 = content12.replace('"📈 Revenue grew', '"Revenue grew')

with open(file_path12, "w", encoding="utf-8") as f:
    f.write(content12)
print("Fixed PreviewSection.tsx")

print("\n✓ All project files cleaned of AI-hinting emojis!")
