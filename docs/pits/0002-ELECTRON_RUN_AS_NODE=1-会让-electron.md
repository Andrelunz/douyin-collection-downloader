# 坑 2 · `ELECTRON_RUN_AS_NODE=1` 会让 electron.exe 退化成 node

窗口起不来，报
   `Cannot read properties of undefined (reading 'whenReady')`。这个变量会从宿主环境继承，
   启动前清掉；`启动界面.cmd` 里已经有 `set "ELECTRON_RUN_AS_NODE="`。
