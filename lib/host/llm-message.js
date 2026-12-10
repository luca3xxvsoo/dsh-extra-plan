// dsh-llm 消息构造的唯一出口：宿主消息工厂只在本文件引用，host 外不得 import @deepseek-ai/dsh-llm。
// 两个封装只做原样透传：实参不裁剪、返回值不重包，消息对象形状与宿主工厂完全一致。
// 导出：userMessageOf、developerMessageOf。

import { createDeveloperMessage, createUserMessage } from '@deepseek-ai/dsh-llm'

export function userMessageOf(...args) {
  return createUserMessage(...args)
}

export function developerMessageOf(...args) {
  return createDeveloperMessage(...args)
}
