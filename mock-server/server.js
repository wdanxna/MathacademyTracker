const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

const tasks = [
  {
    taskId: "7368553",
    topicId: "1727",
    name: "Row Operations on 2x2 Matrices as Products of Elementary Matrices",
    xp: 7
  },
  {
    taskId: "7368554",
    topicId: "1735",
    name: "Partitioned and Block Matrices",
    xp: 7
  },
  {
    taskId: "7368555",
    topicId: "9999",
    name: "Linear Independence in Abstract Vector Spaces",
    xp: 18
  }
];

app.get("/", (_req, res) => res.redirect("/dashboard"));

app.get("/dashboard", (_req, res) => {
  const taskList = tasks
    .map(
      task => `
        <div id="task-${task.taskId}" class="taskUnlocked" progress="0" style="margin-top: 12px;">
          <div class="taskHeader">
            <span class="taskTypeUnlocked">Lesson</span>
            <div class="taskPointsUnlocked">${task.xp} XP</div>
          </div>
          <div id="taskName-${task.taskId}" class="taskNameUnlocked">${task.name}</div>
          <div class="taskButtons">
            <a id="taskStartButton-${task.taskId}" class="taskStartButton button" href="/tasks/${task.taskId}/topics/${task.topicId}/lesson">Start</a>
          </div>
        </div>
      `
    )
    .join("");

  res.send(`<!doctype html>
  <html>
    <head>
      <meta charset="utf-8">
      <title>Mock MathAcademy Dashboard</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 24px; }
        #incompleteTasks { border: 1px solid #ddd; padding: 16px; max-width: 900px; }
        .taskHeader { display: flex; gap: 12px; align-items: center; }
        .taskPointsUnlocked { font-weight: bold; color: #2a7; }
        .taskNameUnlocked { margin: 6px 0; font-size: 16px; }
        .taskButtons { margin-top: 8px; }
        .taskStartButton { background: #4285f4; color: white; padding: 8px 14px; border-radius: 6px; text-decoration: none; }
        .taskStartButton:hover { background: #2f6cd1; }
      </style>
    </head>
    <body>
      <h1>Mock MathAcademy Dashboard</h1>
      <p>This page mimics the real dashboard DOM structure for the extension.</p>
      <div id="courseFrame" class="sidebarFrame">
                <div id="courseHeader">
                    <table>
                        <tbody><tr>
                            <td id="courseName">
                                <a id="courseNameLink" href="/courses/55/progress">Linear Algebra</a>
                            </td>
                            <td id="courseProgress">
                                <!--<div style="display: inline-block; float: right; margin-right: 50px; width: 22px; height: 22px; background: url('/img/knowledge-graph-icon.png') 0px 0px; cursor: pointer;" onclick="showGraph();" title="Show knowledge graph"></div>-->

                                <div id="coursePercentComplete" onclick="showGraph();">
                                    
                                        70%
                                    
                                </div>                              
                            </td>
                        </tr>
                    </tbody></table>
                </div>      
                
                 
                <div id="estimatedCompletion">
                    Estimated completion is <span style="font-weight: bold; color: rgb(30, 25, 78);">mid-January</span>
                </div>
                 
      </div>
      <div id="incompleteTasks">
        ${taskList}
      </div>
    </body>
  </html>`);
});

app.get("/tasks/:taskId/topics/:topicId/lesson", (req, res) => {
  const { taskId, topicId } = req.params;
  const task = tasks.find(t => t.taskId === taskId) || {
    taskId,
    topicId,
    name: `Unknown Topic ${topicId}`,
    xp: 10
  };

  res.send(`<!doctype html>
  <html>
    <head>
      <meta charset="utf-8">
      <title>${task.name}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 24px; }
        #stepsFrame { display: block; }
        #steps { display: inline-block; background: #f7f7f7; padding: 20px; min-width: 320px; }
        .step { margin-bottom: 16px; }
        #finalScreen { display: none; position: relative; background: #eef8ee; padding: 20px; margin-top: 16px; }
        #finalScreen-buttonBar { margin-top: 12px; display: none; }
        #finalScreen-doneButton { background: #4285f4; color: white; padding: 10px 14px; width: 160px; text-align: center; cursor: pointer; border-radius: 6px; }
        .controlRow { margin-top: 12px; display: flex; gap: 8px; }
        button { padding: 8px 12px; }
      </style>
    </head>
    <body>
      <h1>${task.name}</h1>

      <div id="stepsFrame" style="display: block;">
        <div id="steps">
          <div id="step-t3197" class="step" style="display: block">
            <div class="stepName"><span class="stepType">Introduction</span></div>
          </div>
        </div>
      </div>

      <div class="controlRow">
        <button id="btn-perfect">Finish perfectly (earn all ${task.xp} XP)</button>
        <button id="btn-mistake">Finish with a mistake (earn ${Math.max(1, task.xp - 2)} XP)</button>
      </div>

      <div id="finalScreen">
        <div id="finalScreen-completionMessage" style="color: green;">Congratulations! You've completed the lesson.</div>
        <div id="finalScreen-pointsMessage"></div>
        <div id="finalScreen-buttonBar">
          <div id="finalScreen-doneButton">Continue</div>
        </div>
      </div>

      <script>
        const xpPossible = ${task.xp};
        const xpWithOneMistake = Math.max(1, xpPossible - 1);

        function showFinal(xpEarned) {
          const pointsMessage = document.getElementById("finalScreen-pointsMessage");
          if (xpEarned === xpPossible) {
            pointsMessage.innerHTML = "You've been awarded all of the task's <b>"+ xpPossible + "</b> XP, plus a bonus of <b>3</b> XP for answering every question correctly.";
          } else {
            pointsMessage.innerHTML = "You've been awarded all of the task's <b>" + xpEarned + "</b> XP.";
          }

          const finalScreen = document.getElementById("finalScreen");
          finalScreen.style.display = "block";

          const buttonBar = document.getElementById("finalScreen-buttonBar");
          buttonBar.style.display = "block";
        }

        document.getElementById("btn-perfect").addEventListener("click", () => showFinal(xpPossible));
        document.getElementById("btn-mistake").addEventListener("click", () => showFinal(xpWithOneMistake));

        document.getElementById("finalScreen-doneButton").addEventListener("click", () => {
          window.location.href = "/dashboard";
        });
      </script>
    </body>
  </html>`);
});

app.listen(PORT, () => {
  console.log(`Mock MathAcademy server running at http://localhost:${PORT}`);
});

