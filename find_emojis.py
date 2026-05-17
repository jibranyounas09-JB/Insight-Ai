import os

emojis = ['🤖', '✨', '🪄', '🧠', '⚡', '💡', '🤖', '🔮', '🚀']
matches = []

for root, dirs, files in os.walk('E:/FYP Final/fypinsightai/src'):
    dirs[:] = [d for d in dirs if d not in ['.venv', 'node_modules', '.next', '__pycache__']]
    for file in files:
        if file.endswith(('.tsx', '.ts')):
            path = os.path.join(root, file)
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                lines = f.readlines()
            for i, line in enumerate(lines):
                if any(e in line for e in emojis):
                    matches.append(f'{path}:{i+1}:{line.strip()}')

for root, dirs, files in os.walk('E:/FYP Final/fypinsightai/backend'):
    dirs[:] = [d for d in dirs if d not in ['.venv', 'node_modules', '.next', '__pycache__']]
    for file in files:
        if file.endswith(('.py')):
            path = os.path.join(root, file)
            with open(path, 'r', encoding='utf-8', errors='ignore') as f:
                lines = f.readlines()
            for i, line in enumerate(lines):
                if any(e in line for e in emojis):
                    matches.append(f'{path}:{i+1}:{line.strip()}')

with open('emojis.txt', 'w', encoding='utf-8') as f:
    f.write('\n'.join(matches))
