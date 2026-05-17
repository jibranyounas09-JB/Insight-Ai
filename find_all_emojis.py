import os

# Specific emojis to look for
ai_emojis = [
    '🤖', '✨', '🪄', '🧠', '⚡', '💡', '🔮', '🚀',
    '🤯', '🧬', '🌟', '💫', '🎯', '🔬', '🛸', '⚙️',
    '🏗️', '🎨', '📊', '📈', '📉', '🧮', '💻', '🖥️',
    '🤓', '🧑\u200d💻', '👨\u200d💻', '👩\u200d💻', '🦾', '🦿',
    '🚪', '🎉', '🎊', '🥳', '🔥', '💥', '⭐', '🌐',
    '📌', '📍', '🔗', '🔒', '🔓', '🗂️', '📁', '📂',
    '💬', '🗨️', '💭', '📝', '✏️', '🖊️',
    '✅', '❌', '⚠️', '❓', '❗', '🔴', '🟢', '🟡',
    '🔵', '⬆️', '⬇️', '➡️', '⬅️', '↗️', '↘️',
    '🏠', '🏢', '🏭', '🏪', '🏫', '🏥', '🏦',
]

dirs_to_scan = ["E:/FYP Final/fypinsightai/src"]
skip_dirs = {'.venv', 'node_modules', '.next', '__pycache__', '.git'}
extensions = {'.tsx', '.ts'}

results = []
for base in dirs_to_scan:
    for root, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d not in skip_dirs]
        for fname in files:
            ext = os.path.splitext(fname)[1]
            if ext not in extensions:
                continue
            fpath = os.path.join(root, fname)
            try:
                with open(fpath, 'r', encoding='utf-8', errors='ignore') as f:
                    for i, line in enumerate(f, 1):
                        found = [e for e in ai_emojis if e in line]
                        if found:
                            short = os.path.relpath(fpath, "E:/FYP Final/fypinsightai")
                            results.append(f'{short}:{i}  emojis={found}  |  {line.strip()[:150]}')
            except:
                pass

with open("E:/FYP Final/fypinsightai/remaining_emojis.txt", "w", encoding="utf-8") as f:
    f.write(f"Total remaining in src/: {len(results)}\n\n")
    f.write("\n".join(results))
