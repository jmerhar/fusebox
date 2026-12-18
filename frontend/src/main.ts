import { mount } from "svelte";
import App from "./App.svelte";
import { applyTheme, chosenTheme } from "./lib/theme";
import "./app.css";

document.title = "Fusebox";
applyTheme(chosenTheme());
mount(App, { target: document.getElementById("app")! });
