"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CentinelaEvents = void 0;
var CentinelaEvents;
(function (CentinelaEvents) {
    // Agent -> Server
    CentinelaEvents["AGENT_REGISTER"] = "agent:register";
    CentinelaEvents["AGENT_HEARTBEAT"] = "agent:heartbeat";
    CentinelaEvents["CLIENT_INFRACTION"] = "agent:infraction";
    CentinelaEvents["AGENT_SCREENSHOT_RESULT"] = "agent:screenshot_result";
    CentinelaEvents["AGENT_TIME_REQUEST"] = "agent:time_request";
    // Server -> Agent
    CentinelaEvents["CMD_SESSION_LOCK"] = "cmd:session_lock";
    CentinelaEvents["CMD_SESSION_UNLOCK"] = "cmd:session_unlock";
    CentinelaEvents["CMD_SESSION_ADD_TIME"] = "cmd:session_add_time";
    CentinelaEvents["CMD_TOAST"] = "cmd:toast";
    CentinelaEvents["CMD_SCREENSHOT"] = "cmd:screenshot";
    CentinelaEvents["CMD_POLICY_SYNC"] = "cmd:policy_sync";
    CentinelaEvents["CMD_KILL_PROCESS"] = "cmd:kill_process";
    // Server <-> Admin (Web Dashboard & CLI)
    CentinelaEvents["ADMIN_STATIONS_STATE"] = "admin:stations_state";
    CentinelaEvents["ADMIN_INFRACTION_ALERT"] = "admin:infraction_alert";
    CentinelaEvents["ADMIN_SCREENSHOT_READY"] = "admin:screenshot_ready";
    CentinelaEvents["ADMIN_DISPATCH_SESSION"] = "admin:dispatch_session";
    CentinelaEvents["ADMIN_DISPATCH_TOAST"] = "admin:dispatch_toast";
    CentinelaEvents["ADMIN_DISPATCH_SCREENSHOT"] = "admin:dispatch_screenshot";
    CentinelaEvents["ADMIN_DISPATCH_POLICY"] = "admin:dispatch_policy";
    CentinelaEvents["ADMIN_CAMERA_REQUEST"] = "admin:camera_request";
    CentinelaEvents["ADMIN_CAMERA_CANCEL"] = "admin:camera_cancel";
    CentinelaEvents["AGENT_CAMERA_CONSENT_REQUEST"] = "agent:camera_consent_request";
    CentinelaEvents["AGENT_CAMERA_RESULT"] = "agent:camera_result";
    CentinelaEvents["AGENT_LOCATION_RESULT"] = "agent:location_result";
    CentinelaEvents["ADMIN_DISPATCH_LOCATION"] = "admin:dispatch_location";
})(CentinelaEvents || (exports.CentinelaEvents = CentinelaEvents = {}));
